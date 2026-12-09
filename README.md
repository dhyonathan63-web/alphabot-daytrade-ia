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
