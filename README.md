# Leitor na TV

Leitor de EPUB para o navegador da smart TV LG, com o iPhone como controle e gerenciador dos livros.

- **TV:** `https://<usuario>.github.io/leitor-tv/`
- **iPhone:** `https://<usuario>.github.io/leitor-tv/celular.html` (ou pelo QR Code mostrado na TV)

## Como funciona

| Parte | Onde fica |
|---|---|
| Site (TV e iPhone) | GitHub Pages, arquivos estáticos |
| Livros (EPUB original e capa) | Supabase Storage, bucket privado `livros`, pasta de cada conta |
| Posição, preferências, TVs conectadas | Banco Supabase com RLS: cada conta só vê os próprios dados |
| Comandos celular → TV e status TV → celular | Supabase Realtime |
| Pareamento por QR Code/código | Função `pareamento` no Supabase |

Renderização: [epub.js](https://github.com/futurepress/epub.js) 0.3.93, em iframe sem permissão de scripts (scripts dos livros não são executados e ainda são removidos). A posição é salva como CFI (referência ao trecho do texto), por isso mudar fonte, tamanho ou margens não perde o lugar.

### Pareamento
1. A TV pede um código de 6 dígitos (válido por 10 min) e um segredo que fica só na TV.
2. O iPhone, já com a conta aberta, confirma o código (QR Code ou digitado).
3. A TV recebe um token de uso único e entra na conta. A sessão fica registrada no dispositivo.
4. “Desconectar” (no iPhone ou na TV) encerra a sessão da TV no servidor.

## Configuração (uma vez)

1. **Banco:** aplicar `supabase/migrations/20261208_leitor_tv.sql`.
2. **Função:** publicar `supabase/functions/pareamento` com *Verify JWT* desligado (a TV chama antes de ter conta; a função confere o login nas ações que exigem).
3. **Autenticação** (painel Supabase → Authentication):
   - Provedor *Email* ligado.
   - Desligar *Confirm email* **ou** definir *Site URL* como o endereço do site, para o link de confirmação funcionar.
4. **`public/config.js`:** URL do projeto e chave *publishable*.
5. **GitHub Pages:** Settings → Pages → Source: *GitHub Actions*. O workflow `.github/workflows/pages.yml` compila e publica.

## Desenvolvimento

```
npm install
node build.mjs        # gera dist/
```

`dist/index.html?teste=1` abre a TV em **modo de teste** (sem servidor, dados só no navegador) — serve apenas para testar leitura e navegação no computador.
