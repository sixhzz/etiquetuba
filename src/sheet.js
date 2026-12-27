// Monta o HTML das folhas que vão pra impressora ou pro PDF. Medidas em milímetros.
const A4 = { w: 210, h: 297 };
const MARGIN = 5;

const mm = (n) => `${Number(n.toFixed(3))}mm`;

function img(label, box) {
  const k = Math.min(1, box.w / label.w, box.h / label.h); // nunca aumenta a etiqueta
  const w = label.w * k;
  const h = label.h * k;
  const left = box.x + (box.w - w) / 2;
  const top = box.y + (box.h - h) / 2;
  return `<img src="${label.file}" style="left:${mm(left)};top:${mm(top)};width:${mm(w)};height:${mm(h)}">`;
}

// Papel que sai da impressora: girando de lado, a largura vira altura.
const paperSize = (l) => (l.adjust?.rotate % 180 ? { w: l.h, h: l.w } : { w: l.w, h: l.h });

// Ajuste fino do rolo: tamanho em %, giro e deslocamento em relação ao centro do papel.
function adjusted(l, paper) {
  const { dx = 0, dy = 0, scale = 100, rotate = 0 } = l.adjust || {};
  const w = (l.w * scale) / 100;
  const h = (l.h * scale) / 100;
  const turn = rotate ? `;transform:rotate(${rotate}deg)` : '';
  return `<img src="${l.file}" style="left:${mm((paper.w - w) / 2 + dx)};top:${mm((paper.h - h) / 2 + dy)};width:${mm(w)};height:${mm(h)}${turn}">`;
}

function buildSheet(labels, layout) {
  const pages = [];
  const rules = new Map();

  if (layout === 'exact') {
    labels.forEach((l) => {
      const paper = paperSize(l);
      const key = `${paper.w}x${paper.h}`;
      if (!rules.has(key)) rules.set(key, { name: `p${rules.size}`, ...paper });
      pages.push({ ...rules.get(key), body: adjusted(l, paper) });
    });
  } else {
    rules.set('a4', { name: 'a4', ...A4 });
    const cols = layout === 'a4-4' ? 2 : 1;
    const cell = { w: (A4.w - 2 * MARGIN) / cols, h: (A4.h - 2 * MARGIN) / cols };
    const perPage = cols * cols;
    for (let i = 0; i < labels.length; i += perPage) {
      const body = labels
        .slice(i, i + perPage)
        .map((l, j) =>
          img(l, {
            x: MARGIN + (j % cols) * cell.w,
            y: MARGIN + Math.floor(j / cols) * cell.h,
            ...cell,
          })
        )
        .join('');
      pages.push({ name: 'a4', ...A4, body });
    }
  }

  const css = [...rules.values()].map((r) => `@page ${r.name}{size:${mm(r.w)} ${mm(r.h)};margin:0}`).join('');
  const html = pages
    .map((p) => `<div style="page:${p.name};width:${mm(p.w)};height:${mm(p.h - 0.1)}">${p.body}</div>`)
    .join('');
  return `<!doctype html><meta charset="utf-8"><style>${css}
html,body{margin:0;padding:0}
div{position:relative;overflow:hidden;break-after:page}
div:last-child{break-after:auto}
img{position:absolute;display:block;image-rendering:pixelated}
</style>${html}`;
}

module.exports = { buildSheet, paperSize };
