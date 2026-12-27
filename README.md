<img src="src/icon.png" width="96" alt="">

# Etiquetuba

Aplicativo de Windows que transforma etiquetas ZPL (arquivos TXT ou ZPL) em PDF, imagem ou impressão. Funciona sem internet.

## Instalar

**[Baixe o instalador](https://github.com/sixhzz/etiquetuba/releases/latest/download/Instalar-Etiquetuba.exe)** e dê dois cliques nele. O instalador não tem assinatura digital, então o Windows pode mostrar um aviso.

## Usar

1. Arraste um ou vários arquivos para a janela. Cada etiqueta do arquivo aparece separada.
2. Embaixo de cada uma aparece quantas vezes imprimir, lido do comando `^PQ`. Dá pra mudar a quantidade ali mesmo e imprimir só aquela etiqueta.
3. Para todas de uma vez, clique em Imprimir tudo, Salvar PDF ou Salvar imagem. A quantidade vai no nome do arquivo salvo.

## Mexer no código

```powershell
npm install
npm start
npm test
npm run dist
```

A conversão usa [zpl-renderer-js](https://github.com/Fabrizz/zpl-renderer-js) (licença MIT).
