# Para Sempre Nós

Aplicativo privado para casais registrarem memórias, trocarem pedidos e planejarem o casamento. Firebase Authentication identifica os usuários, Firestore sincroniza os registros e Google Drive guarda os arquivos na pasta privada do casal.

## Rodar localmente

1. Registre o app web no Firebase e habilite Authentication por e-mail e senha e um banco Firestore Standard. Copie `.env.example` para `.env.local` e preencha os campos `VITE_FIREBASE_*` com a configuração pública do app web.
2. Publique as regras com `npx -y firebase-tools@latest deploy --only firestore:rules --project parasemprenos` ao trocar de projeto ou alterar as regras. O vínculo limita cada casal a dois perfis. O Firestore guarda separadamente o texto e os metadados das cartas para bloquear a leitura antes do gatilho.
3. Execute `npm install` e `npm run dev`. No PowerShell, use `npm.cmd` se a execução de scripts estiver desabilitada.

## Configurar Google Drive

1. No mesmo projeto Google Cloud do Firebase, habilite Google Drive API e Google Picker API.
2. Configure a tela de consentimento do Google Auth Platform e crie um cliente OAuth do tipo **Aplicativo da Web**. Autorize a origem exata da prévia local e a origem HTTPS final. Se o app estiver no modo de teste, inclua as duas contas Google como usuários de teste.
3. Em `.env.local`, informe o ID público do cliente em `VITE_GOOGLE_DRIVE_CLIENT_ID` e o ID da pasta privada em `VITE_GOOGLE_DRIVE_FOLDER_ID`. Para o Picker, use `VITE_GOOGLE_PICKER_API_KEY` se a chave pública do Firebase estiver restrita a outras APIs. Restrinja a chave do Picker às origens do app e à Google Picker API. Nunca inclua um segredo OAuth na configuração do frontend.
4. Abra **Google Drive** no app e autorize o Google com a conta que tem acesso à pasta. No seletor, escolha a pasta do casal. O app solicita acesso por arquivo (`drive.file`). Se um arquivo compartilhado precisar de autorização individual, escolha **Autorizar arquivo recebido**.
5. Em **Gerenciar arquivos do casal**, o botão de lixeira aparece quando o Drive informa que a conta atual pode mover aquele arquivo para a lixeira. A mídia fica indisponível no app até sua restauração.

A terceira conta pode ser dona da pasta. Cada parceiro envia arquivos com a própria conta de editor. O plano Spark permanece suficiente para Firebase Auth e Firestore dentro das cotas gratuitas, e os arquivos usam a cota Google Drive da conta que os envia.

## Conferir com duas contas

- Cadastre duas contas no app e vincule-as com o código ou QR. Em outra conta, confirme que memórias e pedidos do casal permanecem inacessíveis.
- Envie e responda pedidos. Crie uma carta futura e outra ligada a um marco. Confirme que o conteúdo aparece só após a abertura.
- Com as duas contas Google, teste o envio de foto, áudio e PDF, a leitura pela outra pessoa e a opção de mover um arquivo descartável para a lixeira.
- No noivado, confira o checklist e os quatro estilos do álbum. Defina uma data de casamento já atingida e confirme com cada conta.

O fuso do app para as datas do casal é `America/Sao_Paulo`. Se o navegador bloquear a reprodução automática, use o botão de áudio da carta.

## Publicar na Vercel

Importe o projeto como Vite, configure as mesmas variáveis, use `npm run build` e publique a saída `dist`. O arquivo `vercel.json` inclui o rewrite da SPA. Autorize a origem publicada no cliente OAuth do Google Drive antes de testar em outros dispositivos.

