# BNET — aplicativo para Windows 🐆

**Compartilhar é inevitável.**

Este é o projeto do programa da BNET para PC (feito com Electron, a mesma tecnologia do Discord). Ele abre a BNET numa janela própria, com ícone da pantera, câmera/microfone/compartilhar tela funcionando, e **atualiza sozinho** quando sai versão nova.

## O que tem aqui dentro

| Arquivo | O que é |
|---|---|
| `index.html` | A BNET em si (o mesmo site) |
| `main.js` | A janela do programa, permissões e updates |
| `package.json` | Nome, versão e configurações do instalador |
| `build/icon.ico` | Ícone da pantera (Windows) |
| `.github/workflows/build.yml` | Robô do GitHub que compila o `.exe` pra você |

## 1. Testar no seu PC (sem instalar)

Pré-requisito: instalar o [Node.js](https://nodejs.org) (versão LTS).

Na pasta do projeto, abre o terminal e roda:

```
npm install
npm start
```

A janela da BNET abre. Testa login, grupos, voz e compartilhar tela.

## 2. Gerar o instalador (.exe) no seu PC

```
npm run dist
```

O instalador aparece na pasta `dist/` com nome parecido com `BNET Setup 1.0.0.exe`. É esse arquivo que você manda pra galera instalar.

> ⚠️ **Aviso azul do Windows (SmartScreen):** como o programa não tem certificado pago, na primeira instalação o Windows mostra "O Windows protegeu o computador". É normal pra programa independente: clica em **Mais informações → Executar assim mesmo**.

## 3. Lançar uma atualização (o jeito fácil: GitHub faz tudo)

1. Atualiza o `index.html` com a versão nova da BNET.
2. No `package.json`, sobe o número da versão. Exemplo: `"version": "1.0.0"` → `"version": "1.0.1"`.
3. Sobe os arquivos pro GitHub (repositório **BNET**).
4. Cria uma **tag** com a mesma versão, com `v` na frente: `v1.0.1`.
   - No site do GitHub: **Releases → Draft a new release → Choose a tag → digita `v1.0.1` → Create new tag → Publish release**.
   - Ou pelo terminal: `git tag v1.0.1` e depois `git push origin v1.0.1`.
5. O GitHub Actions compila o `.exe` no Windows e publica na Release automaticamente (leva alguns minutos; dá pra acompanhar na aba **Actions** do repositório).
6. Pronto: quem já tem a BNET instalada recebe o update sozinho — o app baixa em segundo plano e avisa pra reiniciar. 🎉

### Regras de ouro dos updates

- A versão do `package.json` e a tag **precisam ser iguais** (`1.0.1` ↔ `v1.0.1`).
- Cada update precisa de um número **maior** que o anterior, senão o app não percebe que tem versão nova.
- Não apague as Releases antigas do GitHub: é de lá que o app baixa os updates.

## Problemas comuns

- **"npm não é reconhecido"** → o Node.js não está instalado (ou precisa fechar e abrir o terminal depois de instalar).
- **O update não chegou** → confere se a Release foi publicada (aba Releases) e se a versão é maior que a instalada. O app checa ao abrir e a cada 4 horas.
- **Compartilhar tela não abre o seletor** → atualiza o Windows; no Windows 11 o seletor é o nativo do sistema, igual ao Discord.
