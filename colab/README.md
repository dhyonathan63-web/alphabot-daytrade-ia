# AlphaBot + Colab (laboratório v1)

A branch adiciona arquivos de pesquisa sem alterar server.js, App.jsx, motor, banco ou configuração de corretora.

## 1. Backup no Windows
Antes de parar o servidor, abra PowerShell e consulte a pasta real:

```powershell
$data = (Invoke-RestMethod http://127.0.0.1:3001/api/memory/stats).diskStats.dir
$data
```

Se falhar, descubra manualmente a pasta data real do AlphaBot; não invente uma pasta nova.
No painel, pause o robô e o treino contínuo, confirme que não existem posições/ordens pendentes e encerre o servidor local normalmente (Ctrl+C no terminal que executa node server.js). Não use os botões Zerar ou Arquivar Placar. Não encerre se houver posição a reconciliar.

```powershell
$lab = Join-Path $env:USERPROFILE ("AlphaBot-Colab-" + (Get-Date -Format yyyyMMdd-HHmmss))
git clone --single-branch --branch colab-lab-seguro https://github.com/dhyonathan63-web/alphabot-daytrade-ia.git $lab
$backup = Join-Path $env:USERPROFILE ("AlphaBot-Backup-" + (Get-Date -Format yyyyMMdd-HHmmss))
node (Join-Path $lab 'colab/export-memory.mjs') "$data" "$backup"
```

O script não altera a origem e verifica SHA-256 dos arquivos copiados. Ele não é um snapshot transacional: o servidor deve permanecer parado durante a cópia. Se falhar, não use a pasta incompleta.
Reinicie o servidor original normalmente após o backup. Não rode o servidor da cópia do Git.
Mantenha o backup local; faça upload da pasta ao seu Google Drive privado, MyDrive/AlphaBot/backup (ou ajuste BACKUP no notebook). Verifique o conteúdo antes do upload. Não compartilhe memória, credenciais, arquivos .env, dados de corretora ou backup em GitHub. A lista de arquivos é limitada à memória de pesquisa; não é backup de configuração nem de ordens/posições.

## 2. Colab
[Abrir notebook](https://colab.research.google.com/github/dhyonathan63-web/alphabot-daytrade-ia/blob/colab-lab-seguro/colab/AlphaBot_Laboratorio.ipynb).
Escolha CPU ou GPU T4 se disponível. Execute as células em ordem, autorize o Drive.
Sem backup, é possível começar treinamento de candidatos novos; não será continuação da rede original.
A fonte de preços é o arquivo público Binance Data Vision (sem chaves ou ordens).
O notebook salva cache de dados, candidatos, checkpoints e relatório JSON em MyDrive/AlphaBot/runs.
Se houver desconexão, o cache persistente reduz downloads; a retomada exata de treinamento a partir de checkpoint ainda não está implementada.

## 3. Segurança e critérios
- Nenhum resultado é promovido ou importado automaticamente.
- Os modelos Python novos não são compatíveis com o formato da rede JS do AlphaBot.
- Não use os números de treino como prova de rentabilidade.
- O teste histórico pode coincidir com dados já vistos pelo cérebro antigo; uma comparação independente exige períodos novos, separação temporal e paridade entre motores.
- Próximas etapas: adaptador de inferência somente paper, replay com marcação temporal/deduplicação, validação de custos e paridade, comparação com o cérebro existente, supervisor GV Multi IA sem acesso a chaves.
