# Segurança, Repositório Privado GitHub e Análise de Custos

## 1. Política Estrita do Repositório Privado no GitHub

O repositório deve ser mantido **estritamente privado** e conter apenas código-fonte, testes, scripts de build/instalador e documentação técnica.

### Itens PROIBIDOS no Git (bloqueados pelo `.gitignore`)
- Dados reais de moradores, visitantes, veículos ou prestadores (`moradores/`, `visitantes/`).
- Fotografias, documentos digitalizados e gravações CFTV (`fotos/`, `documentos/`, `cftv/`, `*.mp4`, `*.avi`, `*.mkv`).
- Bancos de dados SQLite de produção e snapshots (`data/`, `snapshots/`, `*.sqlite*`, `*.db*`, `*.bak`).
- Variáveis de ambiente locais (`.env`, `.env.*` — apenas `.env.example` é versionado).
- Senhas, tokens OAuth, credenciais Google e chaves de criptografia (`*credentials*.json`, `*token*.json`, `*.key`, `*.pem`, `*.pfx`, `*.p12`, `*.secret`).

### Verificação Obrigatória Antes de Cada `git push`
```powershell
git status --ignored
git diff --cached --name-only
```
Confirme que nenhum arquivo de `data/`, `.env` ou credencial aparece na lista de arquivos preparados para commit.

---

## 2. Salvaguardas Implementadas no Agente Local

- **Consultas SQL parametrizadas**: Todas as operações SQLite utilizam `db.prepare(...).run/get/all` com parâmetros vinculados.
- **Confinamento de caminhos**: Leitura e validação de snapshots verificam padrão seguro de nome e garantem que o caminho resolvido permaneça dentro da pasta `data/snapshots/`.
- **Manifesto sanitizado**: O arquivo `environment_manifest_*.json` inclui apenas parâmetros estruturais (versão de schema, pastas e horários), excluindo senhas e tokens.
- **Execução local isolada**: Na distribuição desktop Windows, o servidor local vincula-se exclusivamente a `127.0.0.1` (não exposto à internet).

---

## 3. Análise Transparente de Custos (Infraestrutura de Baixo Custo)

| Componente | Custo Mensal Estimado | Observação |
| --- | --- | --- |
| Aplicativo Windows + Agente Local Node.js | **R$ 0,00** | Executa no computador já existente da portaria |
| Banco de Dados SQLite (WAL) | **R$ 0,00** | Embutido localmente (zero servidor externo ou licença) |
| Repositório Privado GitHub + Releases | **R$ 0,00** | Plano GitHub Free inclui repositórios privados e 2.000 min/mês de GitHub Actions (suficiente para compilações periódicas de releases) |
| Armazenamento em Nuvem (Google Drive) | **R$ 0,00** (até 15 GB gratuitos) ou plano **Google One / Workspace** já contratado pelo condomínio | **Eventual custo adicional futuro**: somente se o volume total de backups (especialmente CFTV/fotos) ultrapassar a cota gratuita da conta institucional. Recomenda-se avaliar Google One 200 GB / 2 TB ou Google Workspace Business somente após vincular a conta e medir o crescimento real. |
| Certificado Digital Code Signing Windows *(opcional)* | **R$ 0,00** (uso interno sem assinatura) | Sem certificado pago (EV/OV), o Windows SmartScreen exibirá aviso padrão "Mais informações → Executar assim mesmo" na primeira instalação interna. Não é obrigatório para uso exclusivo na portaria do condomínio. |

> **Nenhum serviço pago foi contratado ou ativado nesta etapa.**
