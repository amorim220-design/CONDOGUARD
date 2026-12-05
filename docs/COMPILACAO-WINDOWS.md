# Compilação Windows

Código preparado, não compilado nesta revisão: o ambiente não consegue resolver registry.npmjs.org. Não há EXE validado. As versões de dependências existentes ainda precisam ser resolvidas pelo npm.

No GitHub privado, copie o conteúdo da raiz do projeto (incluindo .github), abra Actions, selecione Release Instalador Windows (Privado), Run workflow. Se a execução passar, baixe o artefato CondoGuard-Portaria-Windows. Alternativamente, em Windows com Node 22, execute `powershell -File scripts/build-windows.ps1` na raiz. O instalador e SHA256SUMS ficam em release. Não inclua JSON OAuth, tokens ou dados reais no repositório.

O instalador não está assinado. Validar em Windows: instalação, SQLite, bandeja, fechamento da janela, reinício, autenticação OAuth desktop, envio e restauração de arquivo descartável. Importação automática do JSON, inicialização com Windows e atualização automática não foram implementadas nesta revisão. Publicação OAuth e API no projeto correto ainda precisam ser confirmadas.
