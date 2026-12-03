@echo off
rem Diagnostico de producao do NVU (SOMENTE LEITURA). Nao grava, nao publica, nao imprime o token.
rem Rode com duplo clique ou pelo CMD, na pasta do projeto. Gera diagnostico-producao.json nesta pasta.
setlocal
cd /d "%~dp0"
echo ==== 1. Node
node --version
if errorlevel 1 goto erro
echo.
echo ==== 2. Contas do gcloud (a ativa tem *) e projeto
call gcloud auth list
call gcloud config get-value project
echo.
echo ==== 3. Teste de seguranca (rede falsa; nada vai para a producao)
node scripts\test-production-diagnostic-guard.mjs
if errorlevel 1 goto erro
echo.
echo ==== 4. Diagnostico somente leitura (projeto vtc-frota-log)
for /f "delims=" %%T in ('gcloud auth print-access-token') do set "TOKEN=%%T"
if not defined TOKEN goto semtoken
node scripts\diagnostics\production-readonly.mjs
set "RESULT=%errorlevel%"
set "TOKEN="
if not "%RESULT%"=="0" goto erro
echo.
echo ==== 5. Relatorio
dir diagnostico-producao.json
echo.
echo Pronto. Envie o arquivo diagnostico-producao.json (so tem contagens e configuracao).
pause
exit /b 0
:semtoken
echo Nao foi possivel obter o token. Rode "gcloud auth login" com a conta do projeto e tente de novo.
:erro
echo.
echo O diagnostico NAO foi concluido. Copie a mensagem acima (sem tokens) e envie.
set "TOKEN="
pause
exit /b 1
