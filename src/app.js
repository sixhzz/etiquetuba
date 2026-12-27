const $ = (id) => document.getElementById(id);
const DEFAULT_SIZE = { w: 100, h: 150 };
const MAX_COPIES = 9999;
const CONFIRM_ABOVE = 100; // acima disso, pergunta antes de imprimir
const NEAR = 3; // mm de diferença pra ainda ser o mesmo tamanho de etiqueta
const SAVED = ['size', 'cw', 'ch', 'dpmm', 'layout', 'printer', 'repeat'];

const EXAMPLE = `^XA^CI28^PW800^LL1200
^FO40,40^GB720,1120,4^FS
^FO70,80^A0N,60,60^FDENVIO EXPRESSO^FS
^FO70,160^A0N,30,30^FDPedido 000123  -  Volume 1/1^FS
^FO40,220^GB720,4,4^FS
^FO90,265^BY4^BCN,200,Y,N,N^FDBR123456789^FS
^FO40,540^GB720,4,4^FS
^FO70,575^A0N,30,30^FDDESTINATÁRIO^FS
^FO70,625^A0N,46,46^FDMaria Exemplo^FS
^FO70,690^A0N,34,34^FDRua das Flores, 100^FS
^FO70,735^A0N,34,34^FDSão Paulo - SP^FS
^FO70,780^A0N,34,34^FDCEP 01000-000^FS
^FO40,850^GB720,4,4^FS
^FO80,890^BQN,2,8^FDQA,ETIQUETA-DE-EXEMPLO^FS
^FO360,960^A0N,34,34^FDEtiqueta de exemplo^FS
^PQ5
^XZ`;

let files = []; // { id, name, text, labels: [{ png, w, h }], error, run }
let nextId = 1;
let busy = false;

function decode(bytes) {
  const b = new Uint8Array(bytes);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b);
  } catch {
    return new TextDecoder('windows-1252').decode(b);
  }
}

// Lê um valor de cada etiqueta do arquivo. null = não deu pra saber de qual etiqueta é cada valor.
function perLabel(text, count, readAll) {
  const blocks = text.match(/\^XA[\s\S]*?\^XZ/gi) || [];
  const values = readAll(blocks);
  const isDrawn = (b) => !/\^DF/i.test(b) && /\^(FD|FV|GB|GF|XG|IM|XF)/i.test(b);
  const drawn = values.filter((_, i) => isDrawn(blocks[i]));
  for (const list of [values, drawn]) {
    if (list.length === count) return list;
  }
  const distinct = new Set((drawn.length ? drawn : values).map((v) => JSON.stringify(v)));
  return Array(count).fill(distinct.size === 1 ? JSON.parse([...distinct][0]) : null);
}

// Quantidade de cada etiqueta (^PQ).
const quantities = (text, count) =>
  perLabel(text, count, (blocks) => blocks.map((block) => {
    const all = [...block.matchAll(/\^PQ\s*(\d+)/gi)];
    return all.length ? Math.max(1, Number(all.at(-1)[1])) : 1;
  }));

// Tamanhos da pessoa. "other" guarda o ajuste das etiquetas que não são nem grande nem pequena.
const PROFILES = { big: 'Grande', small: 'Pequena', other: 'Outros tamanhos' };
const NO_ADJUST = { dx: 0, dy: 0, scale: 100, rotate: 0 };
let profiles = { big: {}, small: {}, other: {} };

function profileOf(label) {
  const off = (p) => Math.max(Math.abs(p.w - label.w), Math.abs(p.h - label.h));
  const [best] = ['big', 'small']
    .filter((id) => profiles[id].w && off(profiles[id]) <= NEAR)
    .sort((a, b) => off(profiles[a]) - off(profiles[b]));
  return best || 'other';
}

const clamp = (v, max, fallback) => (v >= 10 && v <= max ? v : fallback);

// Tamanho escolhido na tela, ou null quando é pra ler do arquivo.
function chosenSize(file) {
  const choice = file.size || $('size').value;
  if (choice === 'auto') return null;
  if (choice in PROFILES) return { w: profiles[choice].w, h: profiles[choice].h };
  if (choice === 'custom') {
    return {
      w: clamp(Number($('cw').value), 400, DEFAULT_SIZE.w),
      h: clamp(Number($('ch').value), 600, DEFAULT_SIZE.h),
    };
  }
  const [w, h] = choice.split('x').map(Number);
  return { w, h };
}

// O próprio ZPL costuma dizer a largura (^PW) e a altura (^LL), em pontos.
function readSize(text, dpmm, fallback) {
  const read = (re) => Number((text.match(re) || [])[1]) / dpmm;
  return {
    w: clamp(read(/\^PW\s*(\d+)/i), 400, fallback.w),
    h: clamp(read(/\^LL\s*(\d+)/i), 600, fallback.h),
  };
}

// Converte o arquivo dando a cada etiqueta o tamanho dela.
async function renderFile(file) {
  const dpmm = Number($('dpmm').value);
  const fixed = chosenSize(file);
  const first = fixed || readSize(file.text, dpmm, DEFAULT_SIZE);
  const images = await window.api.render(file.text, first.w, first.h, dpmm);
  // Como na impressora, o tamanho vale até aparecer outro.
  const sizes = fixed ? [] : perLabel(file.text, images.length, (blocks) => {
    let last = first;
    return blocks.map((b) => (last = readSize(b, dpmm, last)));
  });
  const key = (s) => `${s.w}x${s.h}`;
  const bySize = new Map([[key(first), images]]);
  const qty = quantities(file.text, images.length);
  const labels = [];
  for (let i = 0; i < images.length; i++) {
    const size = sizes[i] || first;
    if (!bySize.has(key(size))) {
      bySize.set(key(size), await window.api.render(file.text, size.w, size.h, dpmm));
    }
    labels.push({ png: bySize.get(key(size))[i], w: size.w, h: size.h, qty: qty[i], index: i });
  }
  // O que a pessoa mudou continua valendo quando o tamanho ou a resolução mudam.
  return labels
    .filter((l) => !file.removed.has(l.index))
    .map((l) => ({ ...l, want: file.wants.get(l.index), log: file.printed }));
}

const allLabels = () => files.flatMap((f) => f.labels);
const cm = (n) => (n / 10).toLocaleString('pt-BR', { maximumFractionDigits: 1 });

async function convert(file) {
  const run = (file.run = (file.run || 0) + 1);
  file.loading = true;
  file.error = null;
  draw();
  let labels = [];
  let error = null;
  if (!/\^XA/i.test(file.text)) {
    error = 'não tem código de etiqueta (ZPL) dentro.';
  } else {
    try {
      labels = await renderFile(file);
      if (!labels.length) error = 'nenhuma etiqueta encontrada.';
    } catch (e) {
      error = `não consegui converter. ${cleanError(e)}`;
    }
  }
  if (file.run !== run) return; // as opções mudaram no meio: vale a conversão mais nova
  Object.assign(file, { labels, error, loading: false });
  draw();
}

function add(name, text) {
  const file = { id: nextId++, name, text, labels: [], error: null, wants: new Map(), printed: new Map(), removed: new Set() };
  files.push(file);
  convert(file);
}

async function addFiles(list) {
  for (const f of list) {
    try {
      add(f.name, decode(await f.arrayBuffer()));
    } catch {
      toast(`Não consegui abrir ${f.name}.`, { bad: true });
    }
  }
}

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

// Troca o tamanho só das etiquetas deste arquivo.
function sizePicker(file) {
  const select = el('select', { className: 'size', title: 'Tamanho das etiquetas deste arquivo' });
  select.setAttribute('aria-label', `Tamanho das etiquetas de ${file.name}`);
  select.append(el('option', { value: '', textContent: 'Trocar tamanho' }));
  for (const o of $('size').options) select.append(el('option', { value: o.value, textContent: o.textContent }));
  select.value = file.size || '';
  select.onchange = () => {
    file.size = select.value;
    if (file.size === 'custom') {
      // As medidas de "Outro tamanho" ficam no painel.
      $('custom').hidden = false;
      $('cw').focus();
    }
    convert(file);
  };
  return select;
}

// Botão que imprime só esta etiqueta, com a quantidade que dá pra mudar.
function quantityBox(file, label) {
  const print = el('button', { className: 'qty', title: 'Imprimir só esta etiqueta' });
  const input = el('input', { type: 'number', min: 1, max: MAX_COPIES, value: times(label) });
  input.setAttribute('aria-label', 'Quantidade desta etiqueta');
  const show = () => { print.textContent = `Imprimir ${times(label)}x`; };
  const set = (n) => {
    label.want = Math.min(MAX_COPIES, Math.max(1, Math.round(n) || 1));
    file.wants.set(label.index, label.want);
    show();
    updateActions();
  };
  const step = (n) => { set(times(label) + n); input.value = times(label); };
  input.oninput = () => { if (input.value) set(Number(input.value)); };
  input.onchange = () => { set(Number(input.value)); input.value = times(label); };
  input.onfocus = () => input.select();
  const less = el('button', { textContent: '−', title: 'Diminuir', onclick: () => step(-1) });
  const more = el('button', { textContent: '+', title: 'Aumentar', onclick: () => step(1) });
  less.setAttribute('aria-label', 'Diminuir quantidade');
  more.setAttribute('aria-label', 'Aumentar quantidade');
  print.onclick = () => run(() => printLabels([label]));
  show();
  const done = file.printed.get(label.index);
  return el('div', { className: 'quantity' },
    ...(done ? [el('p', { className: 'done', textContent: `✓ Impressa ${done.count}x`, title: `Enviada pra impressora às ${done.at}` })] : []),
    print,
    el('div', { className: 'stepper' }, less, input, more),
    el('p', {
      className: label.qty ? 'pq' : 'pq unknown',
      textContent: label.qty ? `No arquivo (PQ): ${label.qty}` : 'Confira o PQ no arquivo',
    }));
}

function updateActions() {
  const labels = allLabels();
  const blocked = busy || files.some((f) => f.loading) || !labels.length;
  const total = labels.reduce((sum, l) => sum + times(l), 0);
  $('print').textContent = total > 1 ? `Imprimir tudo (${total})` : 'Imprimir';
  for (const button of [$('print'), $('pdf'), $('png'), ...document.querySelectorAll('.qty')]) button.disabled = blocked;
}

function draw() {
  document.body.classList.toggle('empty', files.length === 0);
  const labels = allLabels();
  const loading = files.some((f) => f.loading);
  $('count').textContent = loading
    ? 'Convertendo…'
    : labels.length === 1 ? '1 etiqueta pronta' : `${labels.length} etiquetas prontas`;

  $('errors').replaceChildren(
    ...files.filter((f) => f.error).map((f) =>
      el('div', { className: 'error' },
        el('p', { textContent: `${f.name}: ${f.error}` }),
        el('button', { textContent: 'Tirar', onclick: () => { files = files.filter((x) => x !== f); draw(); } })
      )
    )
  );

  $('grid').replaceChildren(
    ...files.flatMap((f) =>
      f.labels.map((l, i) => {
        const src = `data:image/png;base64,${l.png}`;
        const title = f.labels.length > 1 ? `${l.index + 1}. ${f.name}` : f.name;
        const paper = el('button', { className: 'paper', title: 'Ampliar' }, el('img', { src, alt: title }));
        paper.onclick = () => { $('zoom').firstElementChild.src = src; $('zoom').showModal(); };
        const remove = el('button', { textContent: 'Tirar', title: 'Tirar esta etiqueta' });
        remove.onclick = () => {
          f.removed.add(l.index);
          f.labels = f.labels.filter((x) => x !== l);
          if (!f.labels.length) files = files.filter((x) => x !== f);
          draw();
        };
        return el('figure', {}, paper, quantityBox(f, l),
          el('figcaption', {},
            el('div', {},
              el('b', { textContent: title, title: f.name }),
              el('span', { textContent: `${cm(l.w)} × ${cm(l.h)} cm${profileOf(l) === 'other' ? '' : ` · ${PROFILES[profileOf(l)]}`}` }),
              sizePicker(f)),
            remove));
      })
    )
  );
  updateActions();
}

const cleanError = (e) => String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

let toastTimer;
function toast(message, { bad = false, file = null } = {}) {
  const box = $('toast');
  box.replaceChildren(el('span', { textContent: message }));
  if (file) box.append(el('button', { textContent: 'Abrir pasta', onclick: () => window.api.reveal(file) }));
  box.className = bad ? 'on bad' : 'on';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (box.className = ''), bad ? 9000 : 6000);
}

async function run(action) {
  if (busy) return;
  busy = true;
  draw();
  try {
    await action();
  } catch (e) {
    toast(`Não deu certo: ${cleanError(e)}`, { bad: true });
  } finally {
    busy = false;
    draw();
  }
}

// Vale o que a pessoa escolheu na etiqueta; senão, a opção do painel.
const times = (l) => l.want ?? ($('repeat').value === 'file' ? l.qty || 1 : 1);
const wanted = (l) => l.want ?? l.qty;
const stem = (f) => f.name.replace(/\.[^.]+$/, '').slice(0, 70);
const qtyName = (qty) => (qty ? `imprimir ${qty}x` : 'conferir quantidade');

// Um PDF só quando tudo tem a mesma quantidade; senão, um por arquivo e quantidade.
function pdfJobs() {
  const used = files.filter((f) => f.labels.length);
  const labels = allLabels();
  if (new Set(labels.map(wanted)).size === 1) {
    const more = used.length > 1 ? ` e mais ${used.length - 1}` : '';
    return [{ name: `${stem(used[0])}${more} - ${qtyName(wanted(labels[0]))}`, labels }];
  }
  return used.flatMap((f) =>
    [...new Set(f.labels.map(wanted))].map((qty) => ({
      name: `${stem(f)} - ${qtyName(qty)}`,
      labels: f.labels.filter((l) => wanted(l) === qty),
    }))
  );
}
const pngJobs = () =>
  files.flatMap((f) =>
    f.labels.map((l, i) => ({
      name: `${stem(f)}${f.labels.length > 1 ? ` ${l.index + 1}` : ''} - ${qtyName(wanted(l))}`,
      labels: [l],
    }))
  );

// Pergunta com botões. Devolve o valor do botão, ou null se fechar.
function ask(message, choices) {
  const box = $('ask');
  box.firstElementChild.textContent = message;
  return new Promise((resolve) => {
    let answer = null;
    box.lastElementChild.replaceChildren(...choices.map(([text, value, primary]) =>
      el('button', { textContent: text, className: primary ? 'primary' : '', onclick: () => { answer = value; box.close(); } })));
    box.onclose = () => resolve(answer);
    box.showModal();
  });
}

const totalOf = (labels) => labels.reduce((sum, l) => sum + l.times, 0);
const howMany = (n) => (n === 1 ? '1 etiqueta' : `${n} etiquetas`);

async function printLabels(list) {
  const labels = list.map((l) => {
    const p = profiles[profileOf(l)];
    const { dx, dy, scale, rotate } = { ...NO_ADJUST, ...p };
    return { png: l.png, w: l.w, h: l.h, times: times(l), printer: p.printer || '', adjust: { dx, dy, scale, rotate } };
  });
  const total = totalOf(labels);
  if (total > CONFIRM_ABOVE
    && !(await ask(`Vai imprimir ${total} etiquetas. Está certo?`, [['Cancelar', false], [`Imprimir ${total}`, true, true]]))) return;

  const result = await window.api.print(labels, { layout: $('layout').value, printer: $('printer').value });
  const at = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  for (const i of result.sent) {
    const { log, index } = list[i];
    log.set(index, { count: (log.get(index)?.count || 0) + labels[i].times, at });
  }
  const sent = totalOf(result.sent.map((i) => labels[i]));
  const partial = sent ? ` Antes disso, ${howMany(sent)} já foi pra impressora.`.replace(/(etiquetas) já foi/, '$1 já foram') : '';
  if (result.error) toast(`Não deu certo: ${result.error.replace(/[.\s]*$/, '.')}${partial}`, { bad: true });
  else if (result.canceled) { if (sent) toast(`Impressão cancelada.${partial}`); }
  else toast(sent > 1 ? `${sent} etiquetas enviadas pra impressora.` : 'Enviado pra impressora.');
}

// Se já saiu alguma, pergunta se é pra repetir.
async function printAll() {
  const labels = allLabels();
  const missing = labels.filter((l) => !l.log.has(l.index));
  if (missing.length === labels.length) return printLabels(labels);
  const again = ['Imprimir tudo de novo', 'all', !missing.length];
  const answer = await ask(
    missing.length ? 'Algumas etiquetas já foram impressas.' : 'Todas essas etiquetas já foram impressas.',
    [['Cancelar', null], again, ...(missing.length ? [['Só as que faltam', 'missing', true]] : [])]
  );
  if (answer) await printLabels(answer === 'all' ? labels : missing);
}
$('print').onclick = () => run(printAll);

// Só o que o salvamento usa.
const plain = (jobs) => jobs.map((j) => ({ name: j.name, labels: j.labels.map(({ png, w, h }) => ({ png, w, h })) }));
$('pdf').onclick = () => run(async () => {
  const jobs = pdfJobs();
  const file = await window.api.save('pdf', plain(jobs), $('layout').value);
  if (!file) return;
  const qty = wanted(jobs[0].labels[0]);
  if (jobs.length > 1) toast(`${jobs.length} PDFs salvos. A quantidade está no nome de cada um.`, { file });
  else toast(qty ? `PDF salvo. Imprima ${qty}x.` : 'PDF salvo. Confira a quantidade no arquivo.', { file });
});
$('png').onclick = () => run(async () => {
  const jobs = pngJobs();
  const file = await window.api.save('png', plain(jobs));
  if (file) toast(jobs.length > 1 ? `${jobs.length} imagens salvas.` : 'Imagem salva.', { file });
});

$('pick').onclick = $('add').onclick = () => $('file').click();
$('file').onchange = (e) => { addFiles([...e.target.files]); e.target.value = ''; };
$('example').onclick = () => add('Exemplo.txt', EXAMPLE);
$('clear').onclick = () => { files = []; draw(); };
$('zoom').onclick = () => $('zoom').close();

// Arrastar e soltar em qualquer lugar da janela
let depth = 0;
const dragging = (on) => document.body.classList.toggle('dragging', on);
addEventListener('dragenter', (e) => { e.preventDefault(); depth++; dragging(true); });
addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) dragging(false); });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => {
  e.preventDefault();
  depth = 0;
  dragging(false);
  const dropped = [...e.dataTransfer.files];
  if (dropped.length) addFiles(dropped);
  else if (e.dataTransfer.getData('text')) add('Texto solto', e.dataTransfer.getData('text'));
});
addEventListener('paste', (e) => {
  if (e.target.matches('input')) return;
  const pasted = [...e.clipboardData.files];
  if (pasted.length) addFiles(pasted);
  else if (e.clipboardData.getData('text').trim()) add('Código colado', e.clipboardData.getData('text'));
});

const save = () =>
  localStorage.setItem('options', JSON.stringify(Object.fromEntries(SAVED.map((k) => [k, $(k).value]))));
const showCustom = () => {
  for (const id of ['big', 'small']) $(id).setAttribute('aria-pressed', $('size').value === id);
  $('custom').hidden = $('size').value !== 'custom' && !files.some((f) => f.size === 'custom');
};
for (const id of ['size', 'cw', 'ch', 'dpmm']) {
  $(id).addEventListener('change', () => { showCustom(); files.forEach(convert); });
}
for (const id of SAVED) $(id).addEventListener('change', save);
$('repeat').addEventListener('change', () => {
  // Trocar esta opção recomeça a quantidade de todas as etiquetas.
  for (const f of files) {
    f.wants.clear();
    for (const l of f.labels) l.want = undefined;
  }
  draw();
});

// Deixa "Grande" e "Pequena" na lista de tamanhos só quando têm medida.
function applyProfiles() {
  for (const id of ['small', 'big']) {
    const { w, h } = profiles[id];
    const text = `${PROFILES[id]} (${cm(w)} × ${cm(h)} cm)`;
    const option = [...$('size').options].find((o) => o.value === id);
    if (w && option) option.textContent = text;
    else if (w) $('size').options[0].after(el('option', { value: id, textContent: text }));
    else if (option) {
      if (option.selected) $('size').value = 'auto';
      option.remove();
      for (const f of files) if (f.size === id) f.size = '';
    }
  }
}

for (const id of ['big', 'small']) {
  $(id).onclick = () => {
    if (!profiles[id].w) return openSetup(id);
    // Vale pra todos, também pros arquivos que tinham outro tamanho escolhido.
    for (const f of files) f.size = '';
    $('size').value = id;
    $('size').dispatchEvent(new Event('change'));
  };
}

function openSetup(focus) {
  const field = (id, key, text, props) => {
    const input = el('input', { type: 'number', step: 'any', name: `${id}-${key}`, value: profiles[id][key] ?? NO_ADJUST[key] ?? '', ...props });
    return el('label', {}, text, input);
  };
  const choose = (id, key, text, options, value) => {
    const select = el('select', { name: `${id}-${key}` });
    select.append(...options.map(([v, t]) => el('option', { value: v, textContent: t })));
    select.value = value;
    return el('label', {}, text, select);
  };
  $('profiles').replaceChildren(...Object.entries(PROFILES).map(([id, title]) => {
    const p = profiles[id];
    const mine = id !== 'other';
    const printers = [...$('printer').options].slice(1).map((o) => [o.value, o.textContent]);
    if (p.printer && !printers.some(([v]) => v === p.printer)) printers.push([p.printer, `${p.printer} (não encontrada)`]);
    const box = el('fieldset', {}, el('legend', { textContent: title }),
      ...(mine ? [
        field(id, 'w', 'Largura (mm)', { min: 10, max: 400 }),
        field(id, 'h', 'Altura (mm)', { min: 10, max: 600 }),
        choose(id, 'printer', 'Impressora', [['', 'A escolhida no painel'], ...printers], p.printer || ''),
      ] : [el('p', { textContent: 'Pras etiquetas com outra medida. A impressora é a do painel.' })]),
      field(id, 'dx', 'Mover pra direita (mm)', { min: -50, max: 50, title: 'Use número negativo pra mover pra esquerda' }),
      field(id, 'dy', 'Mover pra baixo (mm)', { min: -50, max: 50, title: 'Use número negativo pra mover pra cima' }),
      field(id, 'scale', 'Tamanho da impressão (%)', { min: 50, max: 150 }),
      choose(id, 'rotate', 'Girar', [['0', 'Não girar'], ['90', '90° pra direita'], ['180', 'De ponta-cabeça'], ['270', '90° pra esquerda']], String(p.rotate || 0)));
    if (mine) {
      // As duas medidas juntas, ou nenhuma.
      const [w, h] = box.querySelectorAll('input');
      const pair = () => { w.required = Boolean(h.value); h.required = Boolean(w.value); };
      w.oninput = h.oninput = pair;
      if (id === focus) w.required = h.required = true;
    }
    return box;
  }));
  $('setup').showModal();
  if (focus) document.querySelector(`[name="${focus}-w"]`).focus();
}
$('adjust').onclick = () => openSetup();
$('setup-cancel').onclick = () => $('setup').close();
$('setup').querySelector('form').onsubmit = () => {
  for (const id of Object.keys(PROFILES)) {
    const next = {};
    for (const key of ['w', 'h', 'printer', ...Object.keys(NO_ADJUST)]) {
      const input = document.querySelector(`[name="${id}-${key}"]`);
      if (!input) continue;
      next[key] = key === 'printer' ? input.value : input.value === '' ? NO_ADJUST[key] : Number(input.value);
    }
    profiles[id] = next;
  }
  localStorage.setItem('profiles', JSON.stringify(profiles));
  applyProfiles();
  showCustom();
  save();
  files.forEach(convert);
};

async function start() {
  const saved = JSON.parse(localStorage.getItem('options') || '{}');
  profiles = { ...profiles, ...JSON.parse(localStorage.getItem('profiles') || '{}') };
  applyProfiles();
  try {
    for (const p of await window.api.printers()) {
      $('printer').append(el('option', { value: p.name, textContent: p.label }));
    }
  } catch { /* sem lista, a janela do Windows ainda deixa escolher */ }
  for (const id of SAVED) {
    if (saved[id] === undefined) continue;
    const input = $(id);
    if (input.tagName !== 'SELECT' || [...input.options].some((o) => o.value === saved[id])) input.value = saved[id];
  }
  showCustom();
  draw();
  window.api.onOpenFiles((list) => list.forEach((f) => add(f.name, decode(f.bytes))));
}
start();
