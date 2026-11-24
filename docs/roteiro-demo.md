# Roteiro de demonstração (≈ 10 minutos)

Antes de começar: clique em **Reiniciar demonstração** (rodapé do menu).

1. **Hoje: "o dia em uma tela"** (1 min)
   - Mostre os 4 cards. Clique em **A receber hoje**: o "explique este número" mostra os 3 títulos que formam o valor.
   - Mostre o saldo projetado (passe o mouse no gráfico) e "O que os agentes fizeram".

2. **Copiloto responde com dados reais** (1 min)
   - "Quanto tenho a receber esta semana?"
   - "Quem está atrasado?"

3. **Ação com confirmação: cobrança** (1 min)
   - "Cobra o Restaurante". Aparece o cartão com a mensagem de WhatsApp e o Pix. Clique em **Confirmar**.
   - Destaque: o Copiloto *propõe*, quem decide é você.

4. **Faturamento com nota fiscal** (1,5 min)
   - "Fatura o pedido 1042". O pedido tem roteadores e instalação, então o sistema gera NF-e **e** NFS-e, com impostos, CBS/IBS de teste e provisão do DAS.
   - Confirme. A pendência "Pedido 1042 pronto para faturar" some da Inbox sozinha.
   - Tente de novo, "fatura o pedido 1042": o sistema **recusa** ("já foi faturado"). As regras ficam no código, não no prompt.

5. **Do orçamento à nota** (1,5 min)
   - Vendas → aba **Orçamentos**. O 302 (Escola) está **vencido**, e o Agente Comercial já colocou na Inbox a sugestão de reenviar.
   - No Copiloto: "orçamento para a Padaria de 2 notebooks". Confirme o cartão: nasce o orçamento 304.
   - "Aprova o orçamento 301". O cartão mostra que vira o pedido 1045 **com os preços do orçamento**. Confirme e clique em **Faturar** no pedido novo.
   - Peça de novo "aprova o orçamento 301": o sistema recusa, porque ele já virou pedido.

6. **Extrato bancário e o Agente Financeiro** (1,5 min)
   - Financeiro → Extrato → **Importar extrato do banco** → Confirmar.
   - 4 de 7 transações foram conciliadas sozinhas. Vá para a **Inbox**: o Pix de R$ 890 sem identificação pode ser de 2 clientes. O agente mostra a evidência e você escolhe.
   - Aprove "Lançar como tarifa bancária".

7. **NF-e de compra por XML** (1 min)
   - Arraste `NFe-48721-TechParts.xml` (baixe em Financeiro → Contas a pagar → *XML de exemplo*) para o Copiloto, ou clique em **Lançar NF-e de compra**.
   - O cartão mostra as parcelas e **alerta CFOP divergente** (emitente de MG com CFOP interno). Confirme: 2 contas a pagar criadas.

8. **Cadastros com validação** (1 min)
   - "Cadastra o cliente Farmácia Vida Ltda, CNPJ 11.222.333/0001-81, e-mail contato@farmaciavida.com.br". O CNPJ é conferido pelo dígito verificador; troque o último dígito para ver o cartão bloquear.
   - Em **Cadastros**, clique no lápis do Monitor 24" e mude o preço. O cartão mostra "R$ 899,00 → R$ 949,90" e avisa que pedidos e orçamentos já feitos mantêm o preço.

9. **Auditoria e desfazer** (1 min)
   - **Atividade**: tudo registrado com quem fez (você, Copiloto, agente) e canal.
   - Clique em **Desfazer** no reajuste do monitor: o preço volta. Desfazer um faturamento gera estorno; nada é apagado. Em **Relatórios**, o balancete continua fechando (débitos = créditos).

10. **Ctrl K** (30 s)
   - Ctrl+K → "contas a pagar da semana" → Enter, ou escreva uma pergunta para mandar ao Copiloto.

**Frases que o modo roteirizado entende:** resumo do dia · a receber/pagar hoje/semana/mês · quem está atrasado · cobra o X (por e-mail) · fatura o pedido N · novo pedido para X de N itens · importa o extrato · lança a nota de compra · como está meu caixa · projeção de caixa · resultado do mês · quais as pendências · recebi do X · orçamento para X de N itens · aprova / envia / recusa o orçamento N · orçamentos em aberto · cadastra o cliente X, CNPJ … · muda o preço do monitor para R$ … · atualiza o e-mail do X para ….
Com a chave do Claude, qualquer frase funciona.
