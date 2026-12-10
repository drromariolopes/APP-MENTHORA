/**
 * Envia um email automático e instantâneo assim que alguém responde
 * ao questionário de anamnese (Google Forms).
 *
 * COMO INSTALAR (repita para o formulário em português E para o em espanhol):
 * 1. Abra o formulário em forms.google.com (modo de edição).
 * 2. Clique nos três pontinhos (⋮) no canto superior direito → "Editor de script"
 *    (ou menu "Extensões" → "Apps Script").
 * 3. Apague todo o conteúdo do editor e cole este arquivo inteiro no lugar.
 * 4. Clique no ícone de disquete (Salvar) e dê um nome ao projeto, ex: "Email automático".
 * 5. No menu lateral esquerdo, clique no ícone de relógio ("Acionadores"/"Triggers").
 * 6. Clique em "+ Adicionar acionador" e configure:
 *      - Função a executar: onFormSubmit
 *      - Fonte do evento: Do formulário
 *      - Tipo de evento: Ao enviar formulário
 *    Clique em Salvar.
 * 7. Na primeira vez, o Google vai pedir para você autorizar o script
 *    (é a sua própria conta autorizando seu próprio script — normal e seguro).
 *    Escolha sua conta → "Avançado" (se aparecer) → "Acessar [nome do projeto]".
 * 8. Pronto! Responda o formulário uma vez para testar — o email deve chegar
 *    em poucos segundos.
 *
 * Repita os passos 1 a 8 no OUTRO formulário (o que você ainda não configurou).
 */

function onFormSubmit(e) {
  // Troque o email abaixo se quiser receber em outro endereço.
  var EMAIL_DESTINO = 'dralucianacraveiro@gmail.com';

  var form = FormApp.getActiveForm();
  var response = e.response;
  var itemResponses = response.getItemResponses();

  var linhas = [];
  for (var i = 0; i < itemResponses.length; i++) {
    var pergunta = itemResponses[i].getItem().getTitle();
    var resposta = itemResponses[i].getResponse();
    if (Array.isArray(resposta)) resposta = resposta.join(', ');
    linhas.push(pergunta + '\n' + resposta);
  }

  var corpo = 'Nova resposta recebida em: ' + new Date().toLocaleString('pt-BR') + '\n\n'
    + linhas.join('\n\n')
    + '\n\n---\nVer todas as respostas: ' + form.getEditUrl();

  var assunto = 'Nova resposta — ' + form.getTitle();

  MailApp.sendEmail(EMAIL_DESTINO, assunto, corpo);
}
