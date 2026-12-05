# Configuração do Google Cloud Console e OAuth 2.0 Independente — CondoGuard Portaria

Este guia explica como configurar a **Google Drive API** e as credenciais **OAuth 2.0** para a conta institucional de armazenamento (plano de 2 TB) **sem misturar ou alterar a conta Google usada no desenvolvimento no Google AI Studio**.

---

## 1. Princípios de Independência e Segurança

1. **Contas separadas:** O projeto no Google Cloud Console deve ser configurado para o condomínio, e o login de autorização do backup é feito **selecionando explicitamente a conta institucional de armazenamento** (opção *"Usar outra conta"*).
2. **Seletor obrigatório (`prompt=select_account`):** Ao clicar em **Vincular Google Drive**, o sistema sempre envia `prompt=select_account consent` para `https://accounts.google.com/o/oauth2/v2/auth`. A conta conectada ao AI Studio ou ao navegador nunca é vinculada automaticamente.
3. **Sem senha no aplicativo:** A senha da conta Google institucional **jamais** é digitada ou armazenada no CondoGuard Portaria.
4. **Proteção de tokens e independência de porteiros:** Após confirmação administrativa do e-mail e da cota consultada, os tokens (e eventual `Client Secret`) são protegidos no cofre criptografado local (`AES-256-GCM` + DPAPI no Windows) com renovação automática, permanecendo ativos independentemente de qual porteiro esteja operando o computador.

---

## 2. Variáveis Automáticas no Windows (Zero Edição Manual Obrigatória)

O CondoGuard Portaria resolve automaticamente as variáveis operacionais no Windows e **preserva bancos SQLite e diretórios pré-existentes** quando detectados:

```env
BACKUP_MODE=producao # Também aceita BACKUP_MODE=real
HOST=127.0.0.1
PORTARIA_DATA_DIR=C:/CondoGuard/Dados
PORTARIA_DB_PATH=C:/CondoGuard/Dados/portaria.db
PORTARIA_SNAPSHOTS_DIR=C:/CondoGuard/Snapshots
PORTARIA_RESTORE_DIR=C:/CondoGuard/Restauracao
```

As variáveis `GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_REDIRECT_URI` e `GOOGLE_DRIVE_TARGET_FOLDER` (padrão `CondoGuard Portaria - Backups`) podem ser configuradas diretamente pelo **Assistente OAuth integrado** dentro da área administrativa, sem necessidade de editar arquivos `.env`.

---

## 3. Passo a Passo no Google Cloud Console

1. Acesse [Google Cloud Console](https://console.cloud.google.com/) e crie ou selecione o projeto dedicado ao condomínio.
2. No menu lateral, acesse **APIs e Serviços > Biblioteca**.
3. Pesquise por **Google Drive API** e clique em **Ativar**.
4. Acesse **APIs e Serviços > Tela de permissão OAuth**:
   - Escolha **Interno** (se usar Google Workspace institucional) ou **Externo** (para conta Google padrão de 2 TB).
   - Preencha o nome do aplicativo: `CondoGuard Portaria`.
   - Em **Escopos**, adicione apenas os escopos mínimos:
     - `openid`
     - `email`
     - `https://www.googleapis.com/auth/drive.file`
     - `https://www.googleapis.com/auth/drive.metadata.readonly`
   - Se estiver em modo **Teste (Externo)**, adicione em **Usuários de teste** o **e-mail exato da conta Google institucional de 2 TB** (não é necessário adicionar a conta do desenvolvedor).
5. Acesse **APIs e Serviços > Credenciais > Criar credenciais > ID do cliente OAuth**:
   - Tipo: **Aplicativo da Web**.
   - Em **URIs de redirecionamento autorizados**, cadastre as URIs abaixo:
     - `https://ais-dev-yaavrgfqpbpxxi2uzzfx2a-16592281619.us-west1.run.app/api/oauth/google/callback`
     - `https://ais-pre-yaavrgfqpbpxxi2uzzfx2a-16592281619.us-west1.run.app/api/oauth/google/callback`
     - `http://127.0.0.1:3000/api/oauth/google/callback`
6. Copie apenas o **ID do Cliente** (`...apps.googleusercontent.com`) e o **Client Secret** e informe-os no **Assistente OAuth integrado** dentro do aplicativo (ou opcionalmente no `.env` local, nunca enviado ao GitHub).

---

## 4. Vinculação na Área Administrativa e Criação Automática da Pasta

1. No painel do CondoGuard Portaria, abra **Área administrativa > Vincular Google Drive**.
2. Autentique-se com o **PIN Administrativo local** (porteiros em turno não têm acesso a esta área).
3. No assistente integrado, confira/preencha `GOOGLE_DRIVE_CLIENT_ID`, `Client Secret`, `GOOGLE_DRIVE_REDIRECT_URI` e `GOOGLE_DRIVE_TARGET_FOLDER` (`CondoGuard Portaria - Backups`), clicando em **Salvar configuração OAuth** caso deseje salvar antes.
4. Clique em **Vincular Google Drive**. Na tela oficial do Google:
   - Caso apareça outra conta logada no navegador, clique em **Usar outra conta**.
   - Entre com a conta institucional de 2 TB e autorize o acesso ao Google Drive.
5. De volta ao CondoGuard Portaria, confira o **e-mail autenticado** e a **capacidade real consultada** e clique em **Confirmar vinculação definitiva**.
6. Ao confirmar, o sistema **cria ou localiza automaticamente a pasta `CondoGuard Portaria - Backups`** no Google Drive e registra seu identificador (`targetFolderId`) no SQLite local.
7. Execute primeiro **Executar validação completa (arquivos de teste)** para verificar envio e download byte a byte (SHA-256), preservação de arquivo idêntico, atualização condicional da data remota e renovação automática de token sem enviar dados reais da portaria.
8. Somente após validar com arquivos de teste, clique em **Confirmar e autorizar backups reais**.

