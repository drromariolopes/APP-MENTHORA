# APP-MENTHORA

App de gestão da clínica (agenda, prontuário, documentos, usuários), rodando com Firebase (Authentication + Firestore) e hospedado no GitHub Pages.

## Como ativar o site

1. Vá em **Settings → Pages** deste repositório.
2. Em "Source", escolha a branch `main` e a pasta `/ (root)`.
3. Salve. Em alguns minutos o site estará em `https://drromariolopes.github.io/APP-MENTHORA/`.

## Configurar as regras de segurança do banco de dados

No Firebase Console → Firestore Database → Rules, cole o conteúdo do arquivo `firestore.rules` e publique.

## Criando acessos da equipe

1. Firebase Console → Authentication → Add user (email + senha provisória).
2. Copie o UID gerado.
3. No app, aba "Usuários" → Criar novo acesso → cole o UID, preencha nome e email, escolha o perfil.

A primeira pessoa a fazer login no app vira administradora automaticamente.
