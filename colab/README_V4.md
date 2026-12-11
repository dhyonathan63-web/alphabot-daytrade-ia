# AlphaBot Arena V4

## Colab
[Abrir V4](https://colab.research.google.com/github/dhyonathan63-web/alphabot-daytrade-ia/blob/colab-lab-seguro/colab/AlphaBot_Arena_V4.ipynb).
Selecione GPU, execute tudo uma vez. São 16 experimentos em seis famílias. Cada conclusão é salva. XGBoost usa CUDA se disponível; os demais modelos desta versão usam CPU. Em reconexão, reexecute para retomar a fila. Não inicia uma sessão Colab automaticamente nem contorna limites do serviço.

## Windows
Clone a branch em uma pasta separada. Execute colab/iniciar_v4.ps1. Requer Python, Git, espaço para dados históricos e conexão para instalar dependências. O parâmetro -InstallAtLogon registra uma tarefa do Windows para iniciar no login. Sem ele, abre apenas a sessão atual.
O worker local avalia 10 configurações diferentes das 16 do Colab. Verifica a cada hora se já há novo mês completo (com margem de sete dias). Se não houver, não repete a fila. Para parar, crie arquivo STOP em arena_v4/local; remova para retomar. Para interromper a tarefa agendada: Stop-ScheduledTask -TaskName AlphaBot-Arena-V4; para desativar início automático: Disable-ScheduledTask -TaskName AlphaBot-Arena-V4.

Painel local somente loopback: http://127.0.0.1:5175/. Para exibir também o Colab, indique -Root apontando à pasta AlphaBot sincronizada pelo Google Drive para computador. Sem Drive para computador, os relatórios são independentes e o painel local não recebe status remoto. Não utilize a pasta data original do robô como Root. Não execute múltiplas instâncias do mesmo worker. A pasta pública do aplicativo original não é modificada. Se desejar, copie arena_v4.html como novo arquivo para public/arena-colab.html no projeto local, sem substituir nenhum arquivo preexistente; o painel ainda exige o supervisor na porta 5175.

## Segurança e limites
A V4 mantém os artefatos separados por worker e mês. O campeão V3 é uma referência opcional quando os artefatos e PyTorch estão disponíveis; a rede original 8→12→3 não é retreinada nesta versão. Os períodos de 2026 já foram utilizados no desenvolvimento, portanto não são avaliação independente. A meta de 70% é apenas de pesquisa, combinada com cobertura, PF, custos e drawdown. Atingi-la não prova rentabilidade. O resultado precisa de validação prospectiva. Não conecta corretora, não envia ordens, não instala modelos no AlphaBot local, não utiliza dinheiro real. A fila acaba quando atingir os critérios ou esgotar candidatos; se acabar sem meta, o worker local aguarda dados novos em vez de repetir indefinidamente.
