"""Pruebas locales sin hacer peticiones reales a Cloudflare."""
import io, os, sys, types, unittest, zipfile, sqlite3, tempfile, json
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).resolve().parent))
import nexus_cloud_pages as pages
import nexus_cloud as cloud

def make_zip(entries):
    out = io.BytesIO()
    with zipfile.ZipFile(out,'w', zipfile.ZIP_DEFLATED) as f:
        for name, content in entries.items():
            f.writestr(name,content)
    return out.getvalue()

class CloudPagesTests(unittest.TestCase):
    def test_static_success(self):
        x=pages.static_assets(make_zip({'index.html':'<h1>Hola</h1>', 'css/site.css':'body{color:red}', 'js/app.js':'console.log(1)'}))
        self.assertEqual(len(x),3)
        self.assertIn('index.html',x)

    def test_php_fails(self):
        with self.assertRaisesRegex(ValueError,'PHP'):
            pages.static_assets(make_zip({'index.html':'Hi', 'php/app.php':'<?php echo 1;'}))

    def test_missing_index(self):
        with self.assertRaisesRegex(ValueError,'index.html'):
            pages.static_assets(make_zip({'about.html':'Hello'}))

    def test_path_traversal(self):
        with self.assertRaisesRegex(ValueError,'rutas'):
            pages.static_assets(make_zip({'index.html':'Hi','../foo.css':'a{color:red}'}))

    def test_pages_deploy_api_flow(self):
        row = dict(id='a'*32,user_id='uid',slug='mi-pagina')
        actions=[]
        def fake(method,path,**kw):
            actions.append((method,path,kw))
            if path.endswith('/upload-token'):return {'jwt':'fake-upload-token'}
            if path.endswith('/check-missing'):return kw['payload']['hashes']
            if path.endswith('/deployments'):return {'id':'id-123'}
            if method=='POST' and path.endswith('/pages/projects'):return {'name':pages.project_name(row)}
            return {}
        with patch.dict(os.environ,{'NEXUS_CLOUD_PAGES_ENABLED':'1','CLOUDFLARE_API_TOKEN':'dummy','CLOUDFLARE_ACCOUNT_ID':'b'*32}), patch.object(pages,'_request',side_effect=fake):
            seen=[]
            result=pages.deploy_to_cloudflare(row, {'index.html':b'Hello!'},on_create=seen.append)
        self.assertEqual(result['url'],'https://'+pages.project_name(row)+'.pages.dev')
        self.assertEqual(seen,[pages.project_name(row)])
        self.assertIn('/pages/assets/upload',[t[1] for t in actions])
        self.assertIn('/pages/assets/upsert-hashes',[t[1] for t in actions])
        self.assertTrue(any('deployments' in t[1] for t in actions))

    def test_schema_upgrade_preserves_projects(self):
        with tempfile.TemporaryDirectory() as root:
            dbpath=Path(root)/'usage.sqlite'
            class S:
                USAGE_DB=dbpath
            cloud.schema(S)
            with sqlite3.connect(dbpath) as db:
                columns=[row[1] for row in db.execute('PRAGMA table_info(nx_cloud_projects)')]
                self.assertIn('cf_pages_url',columns)
                self.assertEqual(db.execute('SELECT count(*) FROM nx_cloud_plans').fetchone()[0],12)
                cloud.schema(S)
                self.assertEqual(db.execute('SELECT count(*) FROM nx_cloud_plans').fetchone()[0],12)

    def test_sales_gates(self):
        with patch.dict(os.environ,{'NEXUS_CLOUD_PAGES_ENABLED':'1','CLOUDFLARE_API_TOKEN':'a','CLOUDFLARE_ACCOUNT_ID':'a'*32,'NEXUS_CLOUD_WEB_SALES_READY':'1'},clear=True):
            self.assertTrue(cloud.hosting_ready('web'))
            self.assertTrue(cloud.hosting_ready('access'))
            self.assertFalse(cloud.hosting_ready('minecraft'))
            self.assertFalse(cloud.hosting_ready('bot'))
            self.assertFalse(cloud.hosting_ready())

if __name__=='__main__':unittest.main()

class EndToEndTests(unittest.TestCase):
    def test_demo_upload_deploy_catalog(self):
        with tempfile.TemporaryDirectory() as root:
            class Server:
                ROOT=Path(root)
                USAGE_DB=Path(root)/'state.db'
                @staticmethod
                def feedback_is_admin(identity):return identity['localId']=='admin'
                @staticmethod
                def read_firestore_user_profile(uid,token):return {'plan':'Premium'}
                @staticmethod
                def is_free_plan(profile):return False
            class Handler:
                def __init__(self,path,method='GET',data=b'',extra=None):
                    self.path=path
                    self.headers={'Authorization':'Bearer mock','Content-Length':str(len(data)),**(extra or {})}
                    self.rfile=io.BytesIO(data)
                    self.response=None
                def feedback_identity(self):return {'localId':'admin','email':'admin@example.invalid'}
                def send_json(self,status,value):self.response=(status,value)
            env={'NEXUS_CLOUD_PAGES_ENABLED':'1','CLOUDFLARE_API_TOKEN':'dummy',
                 'CLOUDFLARE_ACCOUNT_ID':'a'*32}
            with patch.dict(os.environ,env,clear=True):
                h=Handler('/api/cloud/admin/pages/demo',method='POST',data=b'{}')
                self.assertTrue(cloud.handle(h,'POST',Server))
                self.assertEqual(h.response[0],201)
                pid=h.response[1]['projectId']
                raw=make_zip({'index.html':'<html><h1>Test</h1></html>','styles.css':'body{}'})
                h=Handler('/api/cloud/upload',method='POST',data=raw,
                          extra={'X-Cloud-Project':pid})
                self.assertTrue(cloud.handle(h,'POST',Server))
                self.assertEqual(h.response[0],201)
                def remote(method,path,**kw):
                    if method=='POST' and path.endswith('/pages/projects'):
                        return {'name':kw['payload']['name']}
                    if path.endswith('/upload-token'):return {'jwt':'testjwt'}
                    if path.endswith('/check-missing'):return kw['payload']['hashes']
                    if path.endswith('/deployments'):return {'id':'deployment-id'}
                    return {}
                with patch.object(pages,'_request',side_effect=remote):
                    h=Handler('/api/cloud/pages/deploy',method='POST',
                              data=json.dumps({'projectId':pid}).encode())
                    self.assertTrue(cloud.handle(h,'POST',Server))
                    self.assertEqual(h.response[0],200)
                    self.assertTrue(h.response[1]['url'].endswith('.pages.dev'))
                    self.assertEqual(h.response[1]['port'],443)
                    h=Handler('/api/cloud/catalog')
                    cloud.handle(h,'GET',Server)
                    project=[p for p in h.response[1]['projects'] if p['id']==pid][0]
                    self.assertEqual(project['status'],'published')
                    self.assertEqual(project['cf_pages_url'],h.response[1]['projects'][0]['cf_pages_url'])
                    self.assertEqual(project['port'],443)
