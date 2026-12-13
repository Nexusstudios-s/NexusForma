
(() => {
  'use strict';
  const KEY = 'nexus-forma-language';
  const GOOGLE_KEY = 'nexus-forma-google-translate';
  let googleMode = false;
  try { googleMode = localStorage.getItem(GOOGLE_KEY) === '1'; } catch (_) {}
  const SUPPORTED = ['es', 'en', 'pt', 'fr'];
  const NAMES = {es:'Español', en:'English', pt:'Português', fr:'Français'};
  const normalize = code => String(code || '').toLowerCase().split(/[-_]/)[0];
  const preferred = (() => {
    try { const stored = localStorage.getItem(KEY); if (SUPPORTED.includes(stored)) return stored; } catch (_) {}
    const browser = normalize(navigator.languages?.[0] || navigator.language || 'es');
    return SUPPORTED.includes(browser) ? browser : 'es';
  })();
  let language = preferred;
  document.documentElement.lang = language;

  // Cada entrada: español, inglés, portugués, francés.
  // Conservamos expresamente los nombres Nexus Forma / Forge / Studios / Music.
  const rows = [
    ['Personajes','Characters','Personagens','Personnages'],
    ['Personajes IA','AI Characters','Personagens IA','Personnages IA'],
    ['Explora los personajes','Explore the characters','Explore os personagens','Explorer les personnages'],
    ['Personaje','Character','Personagem','Personnage'],
    ['Personaje virtual · Nexus Forma','Virtual character · Nexus Forma','Personagem virtual · Nexus Forma','Personnage virtuel · Nexus Forma'],
    ['Crear personaje','Create character','Criar personagem','Créer un personnage'],
    ['Nuevo personaje','New character','Novo personagem','Nouveau personnage'],
    ['Nombre','Name','Nome','Nom'],
    ['Categoría','Category','Categoria','Catégorie'],
    ['Descripción','Description','Descrição','Description'],
    ['Instrucciones de comportamiento','Behavior instructions','Instruções de comportamento','Instructions de comportement'],
    ['Modelo habilitado','Enabled model','Modelo habilitado','Modèle activé'],
    ['Foto del personaje','Character photo','Foto do personagem','Photo du personnage'],
    ['O URL HTTPS de la imagen','Or HTTPS image URL','Ou URL HTTPS da imagem','Ou URL HTTPS de l’image'],
    ['Personaje visible en el catálogo','Character visible in catalog','Personagem visível no catálogo','Personnage visible dans le catalogue'],
    ['Guardar personaje','Save character','Salvar personagem','Enregistrer le personnage'],
    ['Vaciar chat','Clear chat','Limpar conversa','Vider la conversation'],
    ['Mensaje al personaje','Message to character','Mensagem ao personagem','Message au personnage'],
    ['Escribe tu mensaje…','Write your message…','Escreva sua mensagem…','Écrivez votre message…'],
    ['Las respuestas consumen tokens de tu plan.','Responses use tokens from your plan.','As respostas consomem tokens do seu plano.','Les réponses consomment les jetons de votre offre.'],
    ['Solo los administradores pueden modificar estos datos.','Only admins can change this information.','Somente administradores podem alterar estas informações.','Seuls les administrateurs peuvent modifier ces informations.'],
    ['Pedir respuesta a Nexa IA','Ask Nexa AI to reply','Pedir resposta à Nexa IA','Demander une réponse à Nexa IA'],
    ['Respuesta automática de Nexa IA','Automated reply from Nexa AI','Resposta automática da Nexa IA','Réponse automatique de Nexa IA'],
    ['Dejar que Nexa IA me responda automáticamente','Allow Nexa AI to reply automatically','Permitir que a Nexa IA responda automaticamente','Autoriser Nexa IA à me répondre automatiquement'],
    ['Ver enfoque','Show approach','Ver abordagem','Voir l’approche'],
    ['Enfoque oculto','Approach hidden','Abordagem oculta','Approche masquée'],
    ['Preparando respuesta…','Preparing a reply…','Preparando resposta…','Préparation de la réponse…'],
    ['Llegaste al límite de solicitudes de hoy',"You’ve reached today’s request limit",'Você atingiu o limite de solicitações de hoje','Vous avez atteint la limite de requêtes du jour'],
    ['Tus tokens se agotaron',"You’ve run out of tokens",'Seus tokens acabaram','Vos jetons sont épuisés'],
    ['El plan Gratis tiene un límite diario. Vuelve mañana o revisa los planes disponibles.','The Free plan has a daily limit. Come back tomorrow or see available plans.','O plano gratuito tem um limite diário. Volte amanhã ou confira os planos.','L’offre gratuite a une limite quotidienne. Revenez demain ou consultez les offres.'],
    ['Consulta Uso y tokens para ver tu consumo o revisa los planes para continuar.','Check Usage and Tokens or browse plans to continue.','Veja Uso e Tokens ou confira os planos para continuar.','Consultez Utilisation et Jetons ou les offres pour continuer.'],
    ['Actualizar plan','Upgrade plan','Atualizar plano','Changer d’offre'],
    ['Inicio','Home','Início','Accueil'],
    ['Chat IA','AI chat','Chat IA','Chat IA'],
    ['Crear imagen','Create image','Criar imagem','Créer une image'],
    ['Editar foto','Edit photo','Editar foto','Modifier une photo'],
    ['Editar vídeo','Edit video','Editar vídeo','Modifier une vidéo'],
    ['Editar video','Edit video','Editar vídeo','Modifier une vidéo'],
    ['Explorar','Explore','Explorar','Explorer'],
    ['Mini agentes','Mini agents','Miniagentes','Mini-agents'],
    ['Uso y tokens','Usage and tokens','Uso e tokens','Utilisation et jetons'],
    ['Biblioteca','Library','Biblioteca','Bibliothèque'],
    ['Planes','Plans','Planos','Offres'],
    ['Otros','Others','Outros','Autres'],
    ['Plan Gratis','Free plan','Plano gratuito','Offre gratuite'],
    ['Tu cuenta','Your account','Sua conta','Votre compte'],
    ['Sesión activa','Active session','Sessão ativa','Session active'],
    ['Espacio personal','Personal space','Espaço pessoal','Espace personnel'],
    ['Notificaciones','Notifications','Notificações','Notifications'],
    ['Actividad de tu cuenta','Account activity','Atividade da sua conta','Activité de votre compte'],
    ['0 nuevas','0 new','0 novas','0 nouvelle'],
    ['Editar perfil','Edit profile','Editar perfil','Modifier le profil'],
    ['Panel admin','Admin dashboard','Painel de administração','Panneau administrateur'],
    ['Cerrar sesión','Sign out','Sair','Se déconnecter'],
    ['Cambiar tema','Change theme','Alterar tema','Changer le thème'],
    ['Menú de cuenta','Account menu','Menu da conta','Menu du compte'],
    ['Cambiar idioma','Change language','Alterar idioma','Changer de langue'],
    ['Idioma de Nexus Forma','Nexus Forma language','Idioma do Nexus Forma','Langue de Nexus Forma'],
    ['Se detecta el idioma del navegador y puedes cambiarlo.','We detect your browser language, but you can change it.','Detectamos o idioma do navegador, mas você pode alterá-lo.','Nous détectons la langue du navigateur, mais vous pouvez la modifier.'],
    ['Idioma de la aplicación','App language','Idioma do aplicativo','Langue de l’application'],
    ['Se detecta automáticamente según tu navegador. Puedes cambiarlo cuando quieras.','Detected automatically from your browser. Change it at any time.','Detectado automaticamente pelo navegador. Você pode alterar quando quiser.','Détectée automatiquement depuis votre navigateur. Modifiez-la à tout moment.'],
    ['Tu estudio creativo','Your creative studio','Seu estúdio criativo','Votre studio créatif'],
    ['Dale forma a tus ideas','Bring your ideas to life','Dê forma às suas ideias','Donnez vie à vos idées'],
    ['Describe lo que imaginas. Nosotros ponemos el primer píxel.','Describe what you imagine. We take care of the first pixel.','Descreva o que imagina. Nós cuidamos do primeiro pixel.','Décrivez ce que vous imaginez. Nous nous chargeons du premier pixel.'],
    ['Nuevo proyecto','New project','Novo projeto','Nouveau projet'],
    ['Nexus Forma · espacio creativo','Nexus Forma · creative space','Nexus Forma · espaço criativo','Nexus Forma · espace créatif'],
    ['De la idea','From an idea','Da ideia','De l’idée'],
    ['a lo concreto.','to reality.','à realidade.','à la réalité.'],
    ['Conversá, creá imágenes, editá fotos y prepará videos desde un mismo espacio.','Chat, create images, edit photos and prepare videos in one place.','Converse, crie imagens, edite fotos e prepare vídeos em um só lugar.','Discutez, créez des images, retouchez des photos et préparez des vidéos au même endroit.'],
    ['Abrir un chat','Open a chat','Abrir um chat','Ouvrir un chat'],
    ['Iniciá sesión para guardar tus conversaciones.','Sign in to save your conversations.','Entre para salvar suas conversas.','Connectez-vous pour enregistrer vos conversations.'],
    ['Gratis para empezar','Free to start','Grátis para começar','Gratuit pour commencer'],
    ['Disponible en 4 idiomas','Available in 4 languages','Disponível em 4 idiomas','Disponible en 4 langues'],
    ['Sin instalar nada','No installation required','Sem instalação','Sans installation'],
    ['Tu actividad','Your activity','Sua atividade','Votre activité'],
    ['Seguí donde quedaste','Pick up where you left off','Continue de onde parou','Reprenez là où vous en étiez'],
    ['Tu conversación más reciente va a aparecer acá.','Your latest conversation will appear here.','Sua conversa mais recente aparecerá aqui.','Votre conversation la plus récente apparaîtra ici.'],
    ['Empezá una conversación','Start a conversation','Comece uma conversa','Commencer une conversation'],
    ['Abrí el chat y empezá algo nuevo.','Open chat and start something new.','Abra o chat e comece algo novo.','Ouvrez le chat et commencez quelque chose de nouveau.'],
    ['Por ejemplo','For example','Por exemplo','Par exemple'],
    ['Empezá por donde quieras','Start anywhere','Comece onde quiser','Commencez où vous voulez'],
    ['Una pregunta alcanza para arrancar.','One question is enough to get started.','Uma pergunta basta para começar.','Une question suffit pour commencer.'],
    ['Armar una página web','Build a website','Criar um site','Créer un site web'],
    ['De una idea a una estructura clara.','From an idea to a clear structure.','Da ideia a uma estrutura clara.','D’une idée à une structure claire.'],
    ['Entender un tema difícil','Understand a difficult topic','Entender um assunto difícil','Comprendre un sujet difficile'],
    ['Una explicación a tu ritmo.','An explanation at your pace.','Uma explicação no seu ritmo.','Une explication à votre rythme.'],
    ['Destrabar una idea','Unblock an idea','Destravar uma ideia','Débloquer une idée'],
    ['Ordenemos las piezas juntos.','Let’s put the pieces together.','Vamos organizar as peças juntos.','Assemblons les éléments.'],
    ['Tu espacio creativo','Your creative space','Seu espaço criativo','Votre espace créatif'],
    ['¿Qué querés hacer hoy?','What would you like to do today?','O que você quer fazer hoje?','Que voulez-vous faire aujourd’hui ?'],
    ['Entrá directo a lo que necesitás.','Go straight to what you need.','Vá direto ao que precisa.','Accédez directement à ce dont vous avez besoin.'],
    ['Escribí, aprendé o resolvé una duda.','Write, learn or get an answer.','Escreva, aprenda ou tire uma dúvida.','Écrivez, apprenez ou trouvez une réponse.'],
    ['Abrir chat','Open chat','Abrir chat','Ouvrir le chat'],
    ['Convertí una idea en una imagen original.','Turn an idea into an original image.','Transforme uma ideia em uma imagem original.','Transformez une idée en image originale.'],
    ['Abrir generador','Open generator','Abrir gerador','Ouvrir le générateur'],
    ['Ajustá luz, color y composición.','Adjust light, color and composition.','Ajuste a luz, a cor e a composição.','Ajustez la lumière, les couleurs et la composition.'],
    ['Abrir editor','Open editor','Abrir editor','Ouvrir l’éditeur'],
    ['Recortá un clip y preparalo para exportar.','Trim a clip and prepare it for export.','Corte um clipe e prepare-o para exportação.','Découpez une vidéo et préparez-la à l’exportation.'],
    ['Atajos para empezar','Quick start','Atalhos para começar','Raccourcis pour commencer'],
    ['Elegí una tarea y seguí desde el chat.','Choose a task and continue in chat.','Escolha uma tarefa e continue no chat.','Choisissez une tâche et continuez dans le chat.'],
    ['Escritura','Writing','Escrita','Écriture'],
    ['Redactar y pulir textos','Write and refine text','Escrever e aprimorar textos','Rédiger et améliorer des textes'],
    ['Código','Code','Código','Code'],
    ['Entender y resolver un problema','Understand and solve a problem','Entender e resolver um problema','Comprendre et résoudre un problème'],
    ['Ideas','Ideas','Ideias','Idées'],
    ['Explorar posibilidades','Explore possibilities','Explorar possibilidades','Explorer les possibilités'],
    ['Comunidad Nexus','Nexus community','Comunidade Nexus','Communauté Nexus'],
    ['Encontrémonos en Discord','Let’s connect on Discord','Vamos nos encontrar no Discord','Retrouvons-nous sur Discord'],
    ['Ideas, creación y comunidad en un mismo lugar.','Ideas, creation and community in one place.','Ideias, criação e comunidade em um só lugar.','Idées, création et communauté au même endroit.'],
    ['Explora y crea junto a la comunidad.','Explore and create with the community.','Explore e crie com a comunidade.','Explorez et créez avec la communauté.'],
    ['Unirme al servidor','Join the server','Entrar no servidor','Rejoindre le serveur'],
    ['Conecta con el estudio y sus proyectos.','Connect with the studio and its projects.','Conecte-se com o estúdio e seus projetos.','Découvrez le studio et ses projets.'],
    ['Descubre música y comparte tus ideas.','Discover music and share your ideas.','Descubra música e compartilhe ideias.','Découvrez de la musique et partagez vos idées.'],
    ['Un asistente creativo para pensar, escribir, aprender y crear.','A creative AI assistant to think, write, learn and create.','Um assistente criativo de IA para pensar, escrever, aprender e criar.','Un assistant IA créatif pour réfléchir, écrire, apprendre et créer.'],
    ['Historial y uso','History and usage','Histórico e uso','Historique et utilisation'],
    ['De una idea a algo','From an idea to something','De uma ideia para algo','D’une idée à quelque chose'],
    ['extraordinario.','extraordinary.','extraordinário.','d’extraordinaire.'],
    ['Empieza desde cero o elige una inspiración. Después ajusta cada detalle a tu estilo.','Start from scratch or choose an inspiration, then personalize every detail.','Comece do zero ou escolha uma inspiração e personalize cada detalhe.','Partez de zéro ou choisissez une inspiration, puis personnalisez chaque détail.'],
    ['INSPÍRATE','GET INSPIRED','INSPIRE-SE','INSPIREZ-VOUS'],
    ['Elige un punto de partida','Choose a starting point','Escolha um ponto de partida','Choisissez un point de départ'],
    ['Una plantilla carga la descripción y los ajustes. Tú puedes cambiarlos.','A template loads the description and settings. You can edit them.','Um modelo carrega a descrição e as configurações. Você pode alterá-las.','Un modèle charge la description et les réglages. Vous pouvez les modifier.'],
    ['Tu descripción','Your description','Sua descrição','Votre description'],
    ['Mejorar texto','Improve text','Melhorar texto','Améliorer le texte'],
    ['✦ Sorpréndeme','✦ Surprise me','✦ Surpreenda-me','✦ Surprenez-moi'],
    ['Copiar','Copy','Copiar','Copier'],
    ['Limpiar','Clear','Limpar','Effacer'],
    ['Consejo creativo','Creative tip','Dica criativa','Conseil créatif'],
    ['Describe el sujeto, el entorno y la luz para empezar.','Describe the subject, setting and lighting to begin.','Descreva o sujeito, o ambiente e a luz para começar.','Décrivez le sujet, le décor et la lumière pour commencer.'],
    ['Estilo visual','Visual style','Estilo visual','Style visuel'],
    ['Fotografía','Photography','Fotografia','Photographie'],
    ['Cine','Cinema','Cinema','Cinéma'],
    ['Ilustración','Illustration','Ilustração','Illustration'],
    ['Acuarela','Watercolor','Aquarela','Aquarelle'],
    ['Minimalista','Minimalist','Minimalista','Minimaliste'],
    ['Producto','Product','Produto','Produit'],
    ['Más ajustes de imagen','More image settings','Mais ajustes de imagem','Plus de réglages d’image'],
    ['Iluminación','Lighting','Iluminação','Éclairage'],
    ['Natural','Natural','Natural','Naturel'],
    ['Hora dorada','Golden hour','Hora dourada','Heure dorée'],
    ['Estudio suave','Soft studio','Estúdio suave','Studio doux'],
    ['Dramática','Dramatic','Dramática','Dramatique'],
    ['Neón','Neon','Neon','Néon'],
    ['Encuadre','Framing','Enquadramento','Cadrage'],
    ['Equilibrado','Balanced','Equilibrado','Équilibré'],
    ['Plano amplio','Wide shot','Plano aberto','Plan large'],
    ['Primer plano','Close-up','Close-up','Gros plan'],
    ['Vista cenital','Overhead view','Vista superior','Vue de dessus'],
    ['Regla de tercios','Rule of thirds','Regra dos terços','Règle des tiers'],
    ['Paleta','Palette','Paleta','Palette'],
    ['Cálida','Warm','Quente','Chaude'],
    ['Fría','Cool','Fria','Froide'],
    ['Pastel','Pastel','Pastel','Pastel'],
    ['Monocromática','Monochrome','Monocromática','Monochrome'],
    ['Evitar','Avoid','Evitar','Éviter'],
    ['Semilla','Seed','Semente','Graine'],
    ['Nueva variación','New variation','Nova variação','Nouvelle variation'],
    ['Formato','Format','Formato','Format'],
    ['Proporción','Aspect ratio','Proporção','Rapport d’aspect'],
    ['Vibrante','Vibrant','Vibrante','Vibrant'],
    ['Suave','Soft','Suave','Doux'],
    ['Tu configuración','Your settings','Suas configurações','Vos réglages'],
    ['LISTA PARA CREAR','READY TO CREATE','PRONTO PARA CRIAR','PRÊT À CRÉER'],
    ['Generar imagen','Generate image','Gerar imagem','Générer une image'],
    ['Vista previa','Preview','Pré-visualização','Aperçu'],
    ['Creando tu imagen','Creating your image','Criando sua imagem','Création de votre image'],
    ['Puede tardar unos segundos.','This may take a few seconds.','Isso pode levar alguns segundos.','Cela peut prendre quelques secondes.'],
    ['Listo para crear','Ready to create','Pronto para criar','Prêt à créer'],
    ['Copiar descripción','Copy description','Copiar descrição','Copier la description'],
    ['Ver más','See more','Ver mais','Voir plus'],
    ['Idea al azar','Random idea','Ideia aleatória','Idée au hasard'],
    ['Enviar','Send','Enviar','Envoyer'],
    ['Guardar','Save','Salvar','Enregistrer'],
    ['Guardar cambios','Save changes','Salvar alterações','Enregistrer les modifications'],
    ['Cancelar','Cancel','Cancelar','Annuler'],
    ['Eliminar','Delete','Excluir','Supprimer'],
    ['Descargar','Download','Baixar','Télécharger'],
    ['Buscar','Search','Pesquisar','Rechercher'],
    ['Buscar ayuda','Search help','Buscar ajuda','Rechercher de l’aide'],
    ['Cargando…','Loading…','Carregando…','Chargement…'],
    ['Enviar mensaje','Send message','Enviar mensagem','Envoyer le message'],
    ['Cerrar','Close','Fechar','Fermer'],
    ['Editar','Edit','Editar','Modifier'],
    ['Crear','Create','Criar','Créer'],
    ['Subir imagen','Upload image','Enviar imagem','Importer une image'],
    ['Enviar comprobante','Submit payment receipt','Enviar comprovante','Envoyer le justificatif'],
    ['Acceso y seguridad','Access and security','Acesso e segurança','Accès et sécurité'],
    ['Cambiar correo','Change email','Alterar e-mail','Modifier l’adresse e-mail'],
    ['Cambiar contraseña','Change password','Alterar senha','Changer le mot de passe'],
    ['Contraseña actual','Current password','Senha atual','Mot de passe actuel'],
    ['Contraseña nueva','New password','Nova senha','Nouveau mot de passe'],
    ['Repetir contraseña nueva','Repeat new password','Repita a nova senha','Répéter le nouveau mot de passe'],
    ['Nombre visible','Display name','Nome de exibição','Nom affiché'],
    ['Cambiar foto','Change photo','Alterar foto','Changer la photo'],
    ['Tu perfil, a tu estilo.','Your profile, your style.','Seu perfil, seu estilo.','Votre profil, votre style.'],
    ['Cuida tu identidad, tus créditos y tu seguridad en un mismo lugar.','Manage your identity, credits and security in one place.','Gerencie sua identidade, créditos e segurança em um só lugar.','Gérez votre identité, vos crédits et votre sécurité au même endroit.'],
    ['TU ACTIVIDAD','YOUR ACTIVITY','SUA ATIVIDADE','VOTRE ACTIVITÉ'],
    ['PERSONALIZACIÓN','PERSONALIZATION','PERSONALIZAÇÃO','PERSONNALISATION'],
    ['PROTECCIÓN DE CUENTA','ACCOUNT PROTECTION','PROTEÇÃO DA CONTA','PROTECTION DU COMPTE'],
    ['Tu saldo','Your balance','Seu saldo','Votre solde'],
    ['créditos disponibles','available credits','créditos disponíveis','crédits disponibles'],
    ['Tus compras','Your purchases','Suas compras','Vos achats'],
    ['Últimas 20','Latest 20','Últimas 20','20 dernières'],
    ['Todavía no tienes compras registradas.','You have no recorded purchases yet.','Você ainda não tem compras registradas.','Vous n’avez pas encore d’achats enregistrés.'],
    ['✦ NEXUS FORMA · TUS PROPUESTAS','✦ NEXUS FORMA · YOUR SUGGESTIONS','✦ NEXUS FORMA · SUAS SUGESTÕES','✦ NEXUS FORMA · VOS SUGGESTIONS'],
    ['¡Hola! 👋','Hello! 👋','Olá! 👋','Bonjour ! 👋'],
    ['¿Cómo podemos ayudarte?','How can we help you?','Como podemos ajudar?','Comment pouvons-nous vous aider ?'],
    ['Soporte y atención','Support','Suporte','Assistance'],
    ['Atención privada','Private support','Atendimento privado','Assistance privée'],
    ['Centro de ayuda','Help center','Central de ajuda','Centre d’aide'],
    ['Tu conversación','Your conversation','Sua conversa','Votre conversation'],
    ['NEXUS FORMA · SOPORTE','NEXUS FORMA · SUPPORT','NEXUS FORMA · SUPORTE','NEXUS FORMA · ASSISTANCE'],
    ['Nexus Forma es una plataforma creativa de Nexus Studios con chat de IA, generación de imágenes y herramientas de edición. Algunas funciones dependen del plan y del servicio disponible.','Nexus Forma is a creative platform by Nexus Studios with AI chat, image generation and editing tools. Some features depend on your plan and service availability.','Nexus Forma é uma plataforma criativa da Nexus Studios com chat de IA, geração de imagens e ferramentas de edição. Alguns recursos dependem do plano e da disponibilidade.','Nexus Forma est une plateforme créative de Nexus Studios avec chat IA, génération d’images et outils de retouche. Certaines fonctions dépendent de votre offre et des services disponibles.'],
    ['Abre tu perfil y elige español, inglés, portugués o francés. Al entrar se detecta el idioma del navegador.','Open your profile and choose Spanish, English, Portuguese or French. The browser language is detected when you visit.','Abra seu perfil e escolha espanhol, inglês, português ou francês. O idioma do navegador é detectado ao entrar.','Ouvrez votre profil et choisissez l’espagnol, l’anglais, le portugais ou le français. La langue du navigateur est détectée à l’ouverture.'],
    ['Consulta la sección Planes para ver las opciones disponibles y la sección Uso y tokens para tu consumo.','Check Plans for current options and Usage and tokens for your consumption.','Consulte Planos para ver as opções e Uso e tokens para acompanhar o consumo.','Consultez Offres pour les options disponibles et Utilisation et jetons pour votre consommation.'],
    ['En tu perfil encontrarás las opciones de seguridad. Si no puedes iniciar sesión, utiliza la recuperación desde la página de acceso.','Find security options in your profile. If you cannot sign in, use password recovery on the sign-in page.','Encontre as opções de segurança no perfil. Se não conseguir entrar, use a recuperação de senha na página de login.','Les options de sécurité se trouvent dans votre profil. Si vous ne pouvez pas vous connecter, utilisez la récupération du mot de passe sur la page de connexion.'],
    ['Abre Mensajes y envía tu consulta. Un integrante autorizado podrá responderte; la atención no es necesariamente inmediata.','Open Messages and send your question. An authorized team member can reply; replies may not be immediate.','Abra Mensagens e envie sua pergunta. Alguém autorizado da equipe poderá responder; a resposta pode não ser imediata.','Ouvrez Messages et envoyez votre question. Un membre autorisé pourra vous répondre ; la réponse peut ne pas être immédiate.'],
    ['Mensaje reciente','Recent message','Mensagem recente','Message récent'],
    ['Aquí verás los mensajes del equipo','You’ll see messages from the team here','As mensagens da equipe aparecerão aqui','Les messages de l’équipe apparaîtront ici'],
    ['Hacer una pregunta','Ask a question','Fazer uma pergunta','Poser une question'],
    ['Guías y preguntas frecuentes','Guides and FAQs','Guias e perguntas frequentes','Guides et FAQ'],
    ['Tus mensajes son privados y el equipo de Nexus puede responderte aquí.','Your messages are private. The Nexus team can reply here.','Suas mensagens são privadas. A equipe Nexus pode responder aqui.','Vos messages sont privés. L’équipe Nexus peut vous répondre ici.'],
    ['¿En qué podemos ayudarte?','How can we help?','Como podemos ajudar?','Comment pouvons-nous vous aider ?'],
    ['Respuestas rápidas para empezar','Quick answers to get started','Respostas rápidas para começar','Réponses rapides pour commencer'],
    ['¿Qué es Nexus Forma?','What is Nexus Forma?','O que é Nexus Forma?','Qu’est-ce que Nexus Forma ?'],
    ['¿Cómo cambio el idioma?','How do I change the language?','Como altero o idioma?','Comment changer la langue ?'],
    ['¿Dónde están mis planes y tokens?','Where are my plans and tokens?','Onde estão meus planos e tokens?','Où sont mes offres et jetons ?'],
    ['¿Cómo recupero o cambio mi contraseña?','How do I recover or change my password?','Como recupero ou altero minha senha?','Comment récupérer ou changer mon mot de passe ?'],
    ['¿Cómo contacto con una persona de soporte?','How do I contact support?','Como entro em contato com o suporte?','Comment contacter l’assistance ?'],
    ['Términos de uso ↗','Terms of use ↗','Termos de uso ↗','Conditions d’utilisation ↗'],
    ['Privacidad ↗','Privacy ↗','Privacidade ↗','Confidentialité ↗'],
    ['Mensajes','Messages','Mensagens','Messages'],
    ['Ayuda','Help','Ajuda','Aide'],
    ['Conversaciones','Conversations','Conversas','Conversations'],
    ['Tu conversación con Nexus Support · Solo tú y el equipo autorizado','Your chat with Nexus Support · Only you and authorized staff','Seu chat com Nexus Support · Só você e a equipe autorizada','Votre conversation avec Nexus Support · Vous et l’équipe autorisée uniquement'],
    ['Conversación privada y protegida','Private and protected conversation','Conversa privada e protegida','Conversation privée et sécurisée'],
    ['Escríbenos para empezar. El equipo podrá responder desde su bandeja de soporte.','Write to us to get started. Our team can reply from the support inbox.','Escreva para começar. Nossa equipe poderá responder pela caixa de suporte.','Écrivez-nous pour commencer. Notre équipe pourra répondre depuis la messagerie d’assistance.'],
    ['Escribe aquí tu consulta…','Write your message here…','Escreva sua mensagem aqui…','Écrivez votre message ici…'],
    ['No compartas contraseñas ni claves privadas.','Do not share passwords or private keys.','Não compartilhe senhas nem chaves privadas.','Ne partagez pas de mots de passe ni de clés privées.'],
    ['Inicia sesión para utilizar soporte.','Sign in to use support.','Entre para usar o suporte.','Connectez-vous pour utiliser l’assistance.'],
    ['Mensaje enviado.','Message sent.','Mensagem enviada.','Message envoyé.'],
    ['Leído','Read','Lido','Lu'],
    ['Marcar leído','Mark as read','Marcar como lido','Marquer comme lu'],
    ['ACTIVIDAD','ACTIVITY','ATIVIDADE','ACTIVITÉ'],
    ['Google Translate (experimental)', 'Google Translate (experimental)', 'Google Translate (experimental)', 'Google Traduction (expérimental)'],
    ['Traduce más textos con Google. Puede dejar de funcionar.', 'Translates more text with Google. It may stop working.', 'Traduz mais textos com Google. Pode parar de funcionar.', 'Traduit davantage de textes avec Google. Peut cesser de fonctionner.'],
  ];
  const dictionary = new Map(rows.map(row => [row[0], {es:row[0],en:row[1],pt:row[2],fr:row[3]}]));
  const getTranslation = (s, lang=language) => dictionary.get(s)?.[lang] || '';
  const t = (s, lang=language) => lang === 'es' ? s : getTranslation(s,lang) || s;
  const tracked = new WeakMap();
  const attrTracked = new WeakMap();
  const excluded = 'script,style,svg,code,pre,kbd,[translate="no"],[data-no-translate],.notranslate,.nx-support-message-text,.nx-char-bubble,#nxCharsChatMessages,.chat-message-content,.chat-message,.chat-assistant-content,.chat-user-content,.chat-message-text,.chat-bubble,#chatMessages,.markdown-body,.message-markdown,[contenteditable="true"],#nxSupportThreads,#nxBroadcastList,#notificationList';
  let translator = null, translatorLanguage = '', translatorUnavailable = false, revision = 0;
  const cache = new Map();
  let workScheduled = false, busyTranslating = false, translateScheduled = false;
  const isIgnored = node => !node.parentElement || node.parentElement.closest(excluded);
  function applyText(node) {
    if (!node?.isConnected || isIgnored(node)) return;
    const latest = node.nodeValue;
    if (!latest || !latest.trim()) return;
    const old = tracked.get(node);
    const source = !old || (latest !== old.result && latest !== old.source)
      ? latest : old.source;
    const original = source.trim();
    if (!original || original.length > 340 || /^([\d.,\s+%/×—–:·-]+)$/.test(original)) return;
    const translation = language === 'es' ? original : getTranslation(original);
    const prefix = source.match(/^\s*/)[0];
    const suffix = source.match(/\s*$/)[0];
    const result = translation ? prefix + translation + suffix : source;
    tracked.set(node, {source, result});
    if (node.nodeValue !== result) node.nodeValue = result;
    if (language !== 'es' && !translation && original.length >= 4 && !/\b(nexus forma|nexus forge|nexusmusic|nexus studios)\b/i.test(original)) {
      // Traducción local opcional para textos de interfaz aún no incluidos.
      if (node.parentElement?.closest('[data-user-name],[data-user-status],.account-id,.nx-support-recent-preview')) return;
      queueTranslate(node, source);
    }
  }
  const PENDING = new Map();
  function queueTranslate(node,source) {
    if (!('Translator' in window) || translatorUnavailable || PENDING.size>450) return;
    PENDING.set(node,{source,version:revision,lang:language});
    if (!busyTranslating && !translateScheduled) {
      translateScheduled=true;setTimeout(()=>{translateScheduled=false;translatePending();},80);
    }
  }
  async function getTranslator(target) {
    if (translator && translatorLanguage === target) return translator;
    if (!('Translator' in window)) return null;
    try {
      const availability = await window.Translator.availability({sourceLanguage:'es',targetLanguage:target});
      if (availability === 'unavailable') {translatorUnavailable=true;return null;}
      const next = await window.Translator.create({sourceLanguage:'es',targetLanguage:target});
      translator?.destroy?.();translator=next;translatorLanguage=target;
      return next;
    } catch (error) {console.info('Traducción integrada no disponible',error);translatorUnavailable=true;return null;}
  }
  async function translatePending() {
    if(busyTranslating || !PENDING.size) return;
    busyTranslating=true;
    const target=language, engine=await getTranslator(target);
    if(!engine){PENDING.clear();busyTranslating=false;return;}
    let count=0;
    for(const [node,item] of PENDING) {
      PENDING.delete(node);
      if(++count>120) break;
      if(item.version!==revision || item.lang!==language || !node.isConnected || isIgnored(node)) continue;
      const source=item.source.trim();
      const cacheKey=`${target}|${source}`;
      try {
        const translated = cache.has(cacheKey)?cache.get(cacheKey):await engine.translate(source);
        if(!translated || item.version!==revision || item.lang!==language || !node.isConnected) continue;
        if(cache.size>1500)cache.clear();cache.set(cacheKey,translated);
        const current=tracked.get(node);
        if(current?.source===item.source && node.nodeValue===current.result) {
          const prefix=item.source.match(/^\s*/)[0],suffix=item.source.match(/\s*$/)[0];
          const result=prefix+translated+suffix;
          tracked.set(node,{source:item.source,result});node.nodeValue=result;
        }
      } catch (_) { /* Se conserva español si no puede traducirse. */ }
    }
    busyTranslating=false;
    if(PENDING.size && !translateScheduled){
      translateScheduled=true;setTimeout(()=>{translateScheduled=false;translatePending();},100);
    }
  }
  function translateElementAttrs(el) {
    if (!el || el.closest(excluded)) return;
    const attrs = ['placeholder','title','aria-label'];
    let records = attrTracked.get(el);
    if (!records) {records={};attrTracked.set(el,records);}
    for(const attr of attrs) {
      if(!el.hasAttribute(attr))continue;
      const previous=records[attr];const actual=el.getAttribute(attr);
      const source=previous && (actual===previous.result || actual===previous.source)?previous.source:actual;
      const result=t(source);
      records[attr]={source,result};
      if(actual!==result)el.setAttribute(attr,result);
    }
  }
  function applyAll(root=document.body) {
    if(googleMode || !root)return;
    if(root.nodeType===Node.TEXT_NODE){applyText(root);return;}
    if(root.nodeType!==Node.ELEMENT_NODE)return;
    if(root.matches?.(excluded))return;
    translateElementAttrs(root);
    const all=root.querySelectorAll('*');
    all.forEach(translateElementAttrs);
    const walk=document.createTreeWalker(root,NodeFilter.SHOW_TEXT,{acceptNode:n=>isIgnored(n)?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT});
    while(walk.nextNode())applyText(walk.currentNode);
  }
  function updateLanguageUI() {
    document.documentElement.lang=language;
    document.querySelectorAll('[data-nx-language]').forEach(button=>{
      button.classList.toggle('active',button.dataset.nxLanguage===language);
      button.setAttribute('aria-pressed',String(button.dataset.nxLanguage===language));
    });
    const select=document.querySelector('#nxProfileLanguage');if(select) select.value=language;
    const label=document.querySelector('#nxCurrentLanguageLabel');
    const labelText=`🌐 ${t('Idioma de la aplicación')} · ${NAMES[language]}`;
    if(label && label.textContent!==labelText)label.textContent=labelText;
    const opener=document.querySelector('#nxLanguageOpen');
    const openTitle=`${t('Cambiar idioma')} · ${NAMES[language]}`;
    if(opener && opener.title!==openTitle)opener.title=openTitle;
  }
  function googleCookie(target) {
    // El widget histórico de Google observa la cookie googtrans.
    const value = target === 'es' ? '' : `/es/${target}`;
    const settings = `path=/; SameSite=Lax`;
    if (!value) {
      document.cookie = `googtrans=; Max-Age=0; ${settings}`;
      // Algunas versiones del widget crean la cookie en el dominio principal.
      const host = location.hostname.replace(/^www\./, '');
      if (host.includes('.')) document.cookie = `googtrans=; Max-Age=0; ${settings}; domain=.${host}`;
    } else {
      document.cookie = `googtrans=${value}; ${settings}`;
    }
  }
  function protectPersonalInformation() {
    const sensitive = '#accountEmail,#accountName,#accountSubscriptionCountdown,#nxSupportMessages,#nxSupportThreads,#nxSupportRecentText,#nxBroadcastList,#notificationList,#chatMessages,#chatHistory,#profileEmail,#billingHistory,#apiKeyList';
    document.querySelectorAll(sensitive).forEach(el => {
      if (!el.classList.contains('notranslate')) el.classList.add('notranslate');
      if (el.getAttribute('translate') !== 'no') el.setAttribute('translate','no');
    });
  }
  function startGoogleTranslate() {
    if (!googleMode || language === 'es') return;
    protectPersonalInformation();
    googleCookie(language);
    const slot = document.createElement('div');
    slot.id = 'google_translate_element';
    slot.style.display = 'none';
    document.body.appendChild(slot);
    window.googleTranslateElementInit = function() {
      if (!window.google?.translate?.TranslateElement) return;
      new window.google.translate.TranslateElement({
        pageLanguage:'es', includedLanguages:'es,en,pt,fr', autoDisplay:false
      }, slot.id);
      let tries = 0;
      const timer = setInterval(() => {
        const combo = document.querySelector('.goog-te-combo');
        if (combo) {
          clearInterval(timer);
          if (combo.value !== language) {
            combo.value = language;
            combo.dispatchEvent(new Event('change', {bubbles:true}));
          }
        } else if (++tries >= 36) clearInterval(timer);
      }, 250);
    };
    const script = document.createElement('script');
    script.id = 'nx-google-translate-script';
    script.src = 'https://translate.google.com/translate_a/element.js?cb=googleTranslateElementInit';
    script.async = true;
    script.onerror = () => googleFailed();
    document.body.appendChild(script);
    setTimeout(() => {
      if (googleMode && !document.querySelector('.goog-te-combo')) googleFailed();
    }, 10500);
  }
  function googleFailed() {
    if (!googleMode) return;
    googleMode = false;
    try { localStorage.removeItem(GOOGLE_KEY); } catch (_) {}
    googleCookie('es');
    applyAll();updateLanguageUI();
    console.warn('Nexus Forma: Google Translate no está disponible; se utilizan las traducciones propias.');
  }
  function updateGoogleToggle() {
    const button = document.querySelector('#nxGoogleTranslateToggle');
    if (!button) return;
    button.setAttribute('aria-pressed', String(googleMode));
    button.classList.toggle('active',googleMode);
    button.querySelector('.nx-google-toggle-mark').textContent = googleMode ? '✓' : '+';
  }
  function toggleGoogleMode() {
    googleMode = !googleMode;
    try {localStorage.setItem(GOOGLE_KEY, googleMode ? '1' : '0');} catch (_) {}
    googleCookie(googleMode ? language : 'es');
    location.reload();
  }
  function setLanguage(next) {
    next=normalize(next);if(!SUPPORTED.includes(next))return;
    language=next;revision++;PENDING.clear();translatorUnavailable=false;
    try{localStorage.setItem(KEY,next)}catch(_){}
    if (googleMode) {
      googleCookie(next);
      location.reload(); // Google necesita cargar el DOM original en español.
      return;
    }
    applyAll();updateLanguageUI();
    window.dispatchEvent(new CustomEvent('nexus-language-changed',{detail:{language:next}}));
  }
  function hidePopover(){const panel=document.querySelector('#nxLanguagePopover');if(panel)panel.hidden=true;const open=document.querySelector('#nxLanguageOpen');if(open)open.setAttribute('aria-expanded','false');}
  function start() {
    applyAll();updateLanguageUI();updateGoogleToggle();
    startGoogleTranslate();
    document.querySelector('#nxGoogleTranslateToggle')?.addEventListener('click',toggleGoogleMode);
    document.querySelector('#nxLanguageOpen')?.addEventListener('click',()=>{
      const panel=document.querySelector('#nxLanguagePopover');const next=!panel.hidden;panel.hidden=next;
      document.querySelector('#nxLanguageOpen').setAttribute('aria-expanded',String(!next));
    });
    document.querySelectorAll('[data-nx-language]').forEach(button=>button.addEventListener('click',()=>{setLanguage(button.dataset.nxLanguage);hidePopover();}));
    document.querySelector('#nxProfileLanguage')?.addEventListener('change',e=>setLanguage(e.currentTarget.value));
    document.querySelector('#nxProfileLanguageButton')?.addEventListener('click',()=>{
      document.querySelector('#accountMenu').hidden=true;
      document.querySelector('#editProfileButton')?.click();
      setTimeout(()=>document.querySelector('#nxProfileLanguage')?.focus(),40);
    });
    document.addEventListener('click',e=>{
      if(!e.target.closest('#nxLanguagePopover,#nxLanguageOpen'))hidePopover();
    });
    document.addEventListener('keydown',e=>{if(e.key==='Escape')hidePopover();});
    // Las vistas del SPA regeneran partes de la interfaz y pueden cambiar el idioma.
    const observer = new MutationObserver(records=>{
      if (googleMode) {
        protectPersonalInformation();
        return;
      }
      for(const record of records){
        if(record.type==='characterData' && record.target.parentElement && !isIgnored(record.target)) {
          // Evita un bucle: el valor traducido que acabamos de escribir ya está registrado.
          const current=tracked.get(record.target);
          if(current && record.target.nodeValue===current.result)continue;
        }
        if(record.type==='attributes' && !['class','hidden'].includes(record.attributeName))continue;
        if(!workScheduled){workScheduled=true;setTimeout(()=>{workScheduled=false;applyAll();updateLanguageUI();},120);}
      }
    });
    observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','hidden','placeholder','title','aria-label']});
  }
  window.nexusI18n={getLanguage:()=>language,setLanguage,t,refresh:()=>{applyAll();updateLanguageUI();},languages:NAMES,usingGoogle:()=>googleMode};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
