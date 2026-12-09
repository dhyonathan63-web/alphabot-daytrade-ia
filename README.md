# AlphaBot IA • Binance Spot Testnet
A interface mantém o simulador do robô separado da conexão com a Binance. Esta versão não executa ordens, nem mesmo no ambiente de teste: usa o endpoint oficial de validação de ordens, que não altera o saldo. Não contém opção de produção na ponte. O gráfico pode usar cotações públicas da Binance, sem credenciais.

## Executar localmente
1. Instale as dependências com `npm ci`.
2. Em um terminal, execute `npm run dev:broker`. A ponte ouve somente em 127.0.0.1.
3. Em outro terminal, execute `npm run dev` e abra a URL local indicada.
4. Em [Binance Spot Testnet](https://testnet.binance.vision/), entre e gere um par HMAC **de teste**. No menu Corretora do app local, informe o par e confira o saldo fictício. Não use uma chave real. Não mande nenhuma chave por chat, não salve em arquivo do projeto e não suba a ponte em um servidor público.
5. Clique **Validar compra de teste** para enviar uma validação de MARKET de 20 USDT simulados no par selecionado. A validação não é enviada à fila de execução e não gera uma posição. Use **Desconectar** para limpar as chaves da memória da ponte.

A sessão apaga as chaves no fechamento da ponte ou ao desconectar. A integração não habilita execução automática, conta real ou avaliação de lucratividade. O Supervisor do AlphaBot é separado desta conversa.

## Verificar
`npm run test:broker` testa a API simulada local com credenciais fictícias.
`npm run build` compila a interface.

## IA Auditora (aba Supervisor)
A auditora treina uma regressão logística local com os sinais de entrada de operações Spot fechadas no simulador. O treino usa o primeiro bloco; o restante é avaliado em ordem cronológica. O diário é separado por par e intervalo, sem misturar replay histórico com execução simulada ao vivo. Os registros ficam neste navegador e são limpos ao zerar a conta. O painel começa a avaliar com 70 operações válidas (ao menos 40 de treino e 30 de teste).

O painel compara o erro de previsão com a frequência das vitórias no treino. Mede a taxa de operações vencedoras, lucro líquido, queda do saldo e sensibilidade a +0,05% por operação. O placar antigo do treino não é uma estimativa de probabilidade nem autorização para produção. Pelo critério de Spot, sinais de venda não abrem posição vendida no simulador. Nenhuma dessas checagens liga execução na Binance.

Com `node --test auditor.test.js broker.test.js`, rode os testes locais.
O utilitário `node avaliar-spot.mjs caminho.json` compara o filtro experimental com a regra base em blocos cronológicos, usando arquivo de velas BTCUSDT de 5 min no formato da API pública da Binance. O filtro experimental não está ativo no app. O replay pressupõe execução no fechamento e não modela livro de ofertas, preenchimentos parciais; posições abertas entram no saldo pelo último fechamento com custos estimados, sem contar como acerto.

### Validação independente: BTC/USDT, novembro de 2026
O `avaliar-arquivo-spot.mjs` usa o [arquivo público de 5 minutos](https://data.binance.vision/data/spot/monthly/klines/BTCUSDT/5m/BTCUSDT-5m-2026-11.zip). Verificamos o SHA-256 com o arquivo CHECKSUM da Binance e 8.640 velas sem lacunas. São quatro janelas de teste sem sobreposição (3 a 30/11) e dois dias anteriores de treino para cada versão congelada. Cada janela começa com 1.000 USDT fictícios. O resultado do filtro de 0,18 é comparativo; ele não foi ativado no app.

| Estratégia | Operações vencedoras | Soma do resultado das quatro janelas | Maior queda em uma janela |
| --- | ---: | ---: | ---: |
| Regra base | 16/45 (35,6%) | −8,62 USDT | 0,51% |
| Mesmas entradas, +0,05% de custo de ida e volta | 15/45 (33,3%) | −12,22 USDT | 0,57% |
| Filtro seletivo | 10/30 (33,3%) | −7,00 USDT | 0,49% |
| Não operar | 0 operações | 0,00 USDT | 0% |

A auditoria de novembro não usa o diário do navegador nem o piloto de dezembro. Continua sendo um replay de apenas um ativo com execução aproximada ao fechamento. A meta de 70% não foi atingida; nenhuma ordem foi enviada.
