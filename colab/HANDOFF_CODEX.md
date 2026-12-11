# AlphaBot — Handoff para Codex (2026-12-11)

## Missão
Continuar o projeto existente, não reconstruir do zero. O usuário quer acompanhar operações na Binance Spot Testnet, aprender com cada transação encerrada e evoluir continuamente, com interface profissional da Arena Pro. Meta de pesquisa de assertividade >70% em amostras suficientes e avaliação independente; não é promessa de lucro. Não habilitar LIVE, não enviar ordens com dinheiro real, não copiar chaves ou memória privada ao GitHub. Não promover automaticamente pesos experimentais.

## Código e ambientes
- Repositório: dhyonathan63-web/alphabot-daytrade-ia. Branch de pesquisa: colab-lab-seguro. Inspecionar main e branch antes de editar. Não sobrescrever alterações locais.
- Original: Windows D:\robo-daytrade-ia, frontend localhost:5174, bridge localhost:3001, dados D:\robo-daytrade-ia\data. Confirmar caminhos e versão reais antes de agir.
- V4: C:\Users\dhyon\AlphaBot-V4, porta 5175, D:\AlphaBot-Lab, código colab/arena_v4.py, local_supervisor.py, arena_v4.html, iniciar_v4.ps1. O usuário instalou e a fila local de 10 experimentos foi concluída. Corrigida incompatibilidade de UTC do Pandas 3.1.2 e rota com query string. O notebook V4 ainda apontava para revisão anterior e sua última execução observada falhou.
- V5: pacote AlphaBot_Arena_Pro_V5.zip, porta 5176. Interface aprovada, leitura independente de trades.jsonl, deduplicação e treinamento incremental experimental. O painel mostrou 5.224 registros aprendidos; não é contagem de fills confirmados. Foi observado rodando.
- V6: pacote AlphaBot_Arena_Pro_V6.zip (observer_v6.py, arena_v6.html, Instalar_V6.ps1, LEIA-ME.txt), porta 5177 planejada. Pacotes V5/V6 foram entregues no chat, não publicados no GitHub nesta etapa. Procurar no computador (Downloads/AlphaBot-V5/AlphaBot-V6); se não encontrados, solicitar os ZIPs. Instalação V6 não confirmada.
- Colab V6: colab/AlphaBot_Temporal_V6.ipynb, commit 39c3233aa291d0ef6ccce0dda2a0fddebc045bc3. Treina LSTM/Transformer de 32 velas, checkpoint por época, candidato TorchScript SHADOW_ONLY. Não foi executado/verificado no Colab ainda. Requer GPU.
- Drive privado: Meu Drive/AlphaBot/{backup,public_klines,runs,arena_continua_v3,arena_v4,replay_original_v1,arena_v6 (quando gerada)}. Sincronização Drive↔PC pendente. Não publicar conteúdo privado.

## Evidência e riscos
- V3: 67 gerações, campeão 42, 1.082 operações simuladas, 50,18% agregado, PF mínimo 0,81, retorno médio por ativo -0,85%; parada após 25 gerações sem melhora. Dados de 2026 já vistos durante desenvolvimento, não teste independente.
- Replay original: 443.585 registros, 438.516 tuplas repetidas, 5.069 distintas; diminuição do erro interno não comprova rentabilidade. Não misturar pesos da rede original 8→12→3 com redes novas.
- Original já chama learnFromTrade ao encerrar posição local, antes de confirmar a saída na corretora. server.js /api/broker/orders associa ordens por lado oposto sem reconciliar quantidade e taxas reais. App.jsx atualiza posição local antes do retorno da execução. Corrigir isso primeiro em branch de trabalho, sem colocar dinheiro real em risco.
- Última observação da UI original mostrava TESTNET e robô ativo, não confirmação independente de fills. O modo de pesquisa V5 não envia ordens.

## Ordem de trabalho para Codex
1. Inventariar arquivos e status Git local, fazer backup verificado dos dados e configurações sem revelar segredos. Confirmar portas, processos, instalação V5/V6 e estado Testnet, sem executar ordens durante auditoria.
2. Preservar interface Arena Pro aprovada; painel unificado com operações, indicadores, gráficos, ranking, memória, diário de erros, estado real de workers e sincronização. Não mostrar métricas inventadas.
3. Implementar ledger de execuções Testnet confirmado (IDs de ordem/fill, timestamps UTC, quantidade, preço, comissão e ativo, origem, contexto de entrada). Reconciliação idempotente de fills parciais, duplicados, rejeições, taxas, reset Testnet e reinício. Não tratar venda Spot como short alavancado. Nunca aprender como lucro realizado um resultado apenas estimado ou não confirmado.
4. Vincular cada decisão às execuções reais de teste com IDs persistentes; registrar experiências sem duplicação; treino incremental de candidato por operação encerrada confirmada, sem substituir o cérebro ativo. Aprender com erros via hipóteses testáveis e evidência, não regras absolutas derivadas de uma perda.
5. Corrigir/validar notebook Colab V6 com GPU, verificação de features sem leakage e equivalência de inferência local; sincronizar manifestos/artefatos via Drive privado. Previsões em shadow registradas antes do resultado; observar em dados inéditos após congelamento. Não usar testes conhecidos para promover modelos.
6. Orquestrar treinamento local automático com dados novos, checkpoints, recuperação, heartbeat e erros visíveis; Colab para tarefas pesadas dentro dos limites da sessão. Não tentar manter sessão artificialmente ativa. Sem repetir buscas indefinidamente no mesmo conjunto.
7. Comparar campeão e desafiantes com custos, cobertura, PF, drawdown e validação prospectiva. Meta de pesquisa 70% em mais de uma janela, mínimo de 1.000 operações simuladas distintas na avaliação, PF>=1,5, retorno positivo, DD<=10% conforme protocolo de pesquisa; revisar definição de carteira e execução antes de aplicar. Não prometer desempenho.
8. Implementar testes unitários/integrados (mocks de exchange, fills parciais, falhas, reinício, duplicação, segurança TESTNET-only), rodar build e documentar resultados. Somente depois considerar integração supervisionada de candidatos em simulação. Kronos, PPO e GV Multi IA ficam como extensões futuras, não implementadas.

## Entrega
Trabalhar no repositório real e no computador autorizado via Codex, quando disponível. Manter main e dados de produção intactos até revisão. Reportar commits, testes executados, problemas restantes e instruções mínimas ao usuário. Não afirmar instalação, operação ou treinamento sem evidência. A prioridade é aprendizado útil e contínuo, não quantidade de gerações.
