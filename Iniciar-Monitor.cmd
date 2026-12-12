@echo off
cd /d "%~dp0"
where node >nul 2>&1 || goto missing
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)" || goto missing
if not exist node_modules\.bin\vite.cmd (
  call npm ci
  if errorlevel 1 goto failure
)
node -e "const net=require('node:net'); for (const port of [3000,3001,5174]) { const s=net.createServer(); s.on('error',()=>{console.error('Porta ocupada:',port); process.exitCode=1}); s.listen(port,()=>s.close()) }"
if errorlevel 1 goto failure
start "AlphaBot - Testnet e monitor" cmd /k node server.js --monitor
node -e "for (const [name,entries] of Object.entries(require('node:os').networkInterfaces())) for (const ip of entries) if (ip.family==='IPv4' && /^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(ip.address)) console.log('Celular na mesma rede privada -',name,'http://'+ip.address+':3000/')"
call npm run dev -- --host 127.0.0.1 --port 5174 --strictPort --open
exit /b
:missing
echo Instale Node.js 24 ou superior para iniciar.
:failure
pause
exit /b 1
