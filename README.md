# Etiquetas

Aplicativo de Windows que transforma etiquetas ZPL (arquivos TXT ou ZPL) em PDF, imagem ou impressão. Funciona sem internet.

## Instalar

**[Baixar o instalador](https://github.com/sixhzz/etiquetas/releases/latest/download/Instalar-Etiquetas.exe)** e dar dois cliques. O instalador não tem assinatura digital, então o Windows pode mostrar um aviso.

## Usar

1. Arraste um ou vários arquivos para a janela. Cada etiqueta do arquivo aparece separada.
2. Embaixo de cada uma aparece quantas vezes imprimir, lido do comando `^PQ`.
3. Clique em Imprimir, Salvar PDF ou Salvar imagem. A quantidade vai no nome do arquivo salvo.

## Mexer no código

```powershell
npm install
npm start
npm test
npm run dist
```

A conversão usa [zpl-renderer-js](https://github.com/Fabrizz/zpl-renderer-js) (licença MIT).
