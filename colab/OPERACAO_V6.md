# Arena V6 na branch de pesquisa

Use Node 24, npm ci, node server.js e, em outro terminal, npm run dev -- --port 5174 --strictPort. Execute uma única ponte por diretório de dados. O painel principal inclui o módulo Arena. A ponte aceita somente Testnet. O modo Paper funciona sem conta, mas requer cotações públicas. O scanner e a estratégia de entrada rodam no navegador. O watchdog da ponte reconcilia pendências e monitora saídas a cada dez segundos.

A ponte verifica as credenciais BINANCE_TESTNET_API_KEY e BINANCE_TESTNET_API_SECRET se já estiverem configuradas no processo ou .env privado. Guarde a pasta data e as configurações privadas antes de instalar no computador. Para trocar de conta ou chave, reconcilie primeiro as posições. Cada chave usa um arquivo spot-*.json distinto. O painel conta somente ciclos do registro novo. Arquivos e ordens anteriores ficam fora da contagem. Não misture abas de versões antigas e novas.

Uma resposta incerta mantém a decisão pendente. Verifique a ordem pelo clientOrderId na Testnet. Divergência de identidade, comissão sem conversão verificada ou fills incompletos exigem revisão. Preserve o arquivo para auditoria. A memória incremental registra o retorno médio por símbolo e estado de entrada, incluindo perdas, e mantém o candidato separado do cérebro em uso.

## Observador

Execute AlphaBot_Temporal_V6.ipynb com GPU e Drive privado. O protocolo v2 usa 32 velas fechadas, oito indicadores, entrada na abertura seguinte à decisão e saída quatro períodos depois. O notebook preserva a pasta v1 e grava em AlphaBot/arena_v6/temporal_2026_v2. Sincronize essa pasta pelo Drive para computador. Use somente artefatos do seu próprio notebook. O hash verifica integridade, sem autenticar a autoria.

No PC com Python 3.12 e PyTorch, execute a partir da raiz:

```
python colab/shadow_v6.py "CAMINHO_DA_PASTA_SINCRONIZADA/temporal_2026_v2"
```

O processo lê o manifesto a cada dois minutos, confere SHA256 e inferência, grava previsões e resultados em data/shadow_v6/research.sqlite e atualiza status.json. Deixe a mesma versão congelada por 60 dias. Trocar o manifesto inicia outra amostra. Interrupções acima das últimas 1.000 velas podem deixar saídas sem avaliação. Cobertura indica fração de previsões resolvidas selecionadas. O painel mostra a última atualização e os erros.

O teste prospectivo considera duas janelas de 30 dias, posição única de 10% do patrimônio, custos do manifesto e preferência pela maior probabilidade em empates de horário. Exige 1.000 operações distintas no total, ao menos 200 em cada janela, taxa de acerto acima de 70%, PF mínimo de 1,5, retorno positivo e drawdown de fechamento de até 10% por janela. A avaliação precisa de revisão de cobertura e execução antes de qualquer decisão. Nenhum resultado promove o candidato automaticamente.

## Validação local

- node --test spotLedger.test.js passou em nove testes com dados artificiais e ponte HTTP isolada.
- python colab/test_shadow_v6.py passou em dois testes com NumPy, pandas e PyTorch 2.9.1 CPU. Pesos de teste, sem treino Colab.
- npm run build e npm run lint concluíram com avisos. Chromium confirmou o painel em Paper com o feed indisponível.
- Acesso à Testnet e ao feed público bloqueado pelo proxy na nuvem. Sem validação de ordens externas, sincronização real, instalação Windows ou meta de desempenho.

## Monitor do celular

Inicie a ponte com `node --use-env-proxy server.js --monitor` e o painel com `npm run dev -- --host 127.0.0.1 --port 5174 --strictPort`. Mantenha o painel principal aberto no computador para gerar decisões e treinar. O monitor não inicia operações. Após 30 segundos sem sinal do painel ele indica a interrupção.

No Codex Cloud, configure uma prévia HTTP privada na porta 3000 e abra o endereço autenticado no celular. A porta 3000 exibe somente o monitor e o resumo de dados Testnet. A autenticação é fornecida pela prévia da nuvem. Em rede local, qualquer dispositivo que alcançar essa porta pode ler o resumo. Use apenas rede privada confiável. Com o monitor ativo a ponte de ordens escuta somente em 127.0.0.1.

O gráfico soma os resultados dos últimos 40 fechamentos a partir de zero. O total líquido cobre todo o registro da chave conectada. A variação de acertos compara dois blocos consecutivos de 20 posições encerradas e é descritiva. A avaliação prospectiva usa as janelas independentes do observador.

No Windows com Node 24, extraia o pacote em uma pasta própria e abra Iniciar-Monitor.cmd. O terminal mostra o endereço da rede privada para o celular. Mantenha os terminais abertos. O treino BTCUSDT de 15 minutos roda na ponte com o monitor ativo, mesmo com o painel fechado. Ele verifica a disponibilidade de novas velas a cada minuto, salva o candidato em data/research/btc-15m-shadow.json e mantém os dados de simulação separados dos fechamentos Testnet. O painel principal continua necessário para novas decisões de entrada.
