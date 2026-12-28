// The few controls of the sheets. Each is an ordinary form element underneath, so keyboard and screen readers know what it is.
let count = 0;
const id = () => `c${++count}`;

export function el(tag, more = {}, ...inside) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(more)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e && k !== 'list' && k !== 'form') e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...inside.filter((x) => x !== null && x !== undefined && x !== false));
  return e;
}

export const note = (text) => el('p', { className: 'note' }, text);
export const button = (text, onclick, more = {}) => el('button', { type: 'button', textContent: text, onclick, ...more });
export const group = (title, ...inside) => el('section', { className: 'group' }, el('h3', { textContent: title }), ...inside);

// one of a few: options [[value, text], ...]
export function choice(label, options, value, on) {
  const name = id();
  return el(
    'div',
    { className: 'choice', role: 'radiogroup', 'aria-label': label },
    ...options.map(([v, text]) =>
      el('label', {}, el('input', { type: 'radio', name, value: v, checked: v === value, onchange: () => on(v) }), el('span', { textContent: text })),
    ),
  );
}

// one of many, one below the other: options [{ value, text, group, colour, picture }, ...]. Those of one group stand under its name, and a dot shows the colour;
// both can be missing. If they have pictures, they stand side by side as tiles
export function picks(label, options, value, on) {
  const name = id(),
    groups = new Map(),
    tiles = options.some((o) => o.picture);
  for (const { value: v, text, group: title = '', colour, picture } of options) {
    const input = el('input', { type: 'radio', name, value: v, checked: v === value, onchange: () => on(v) }),
      image = picture ? el('img', { src: picture, alt: '', width: 132, height: 188, decoding: 'async', draggable: false }) : null,
      dot = colour && !tiles ? el('i') : null;
    dot?.style.setProperty('--dot', colour);
    if (!groups.has(title)) groups.set(title, []);
    groups.get(title).push(el('label', {}, input, el('span', {}, image, dot, text)));
  }
  const rows = [...groups].flatMap(([title, labels]) =>
    tiles ? el('section', { className: 'group' }, title ? el('h3', { textContent: title }) : null, el('div', { className: 'side' }, ...labels)) : title ? group(title, ...labels) : labels,
  );
  return el('div', { className: tiles ? 'picks tiles' : 'picks', role: 'radiogroup', 'aria-label': label }, ...rows);
}

// colours: [[value, name, css colour], ...]
export function swatches(label, colours, value, on) {
  const name = id();
  return el(
    'div',
    { className: 'field' },
    el('span', { className: 'label', textContent: label }),
    el(
      'div',
      { className: 'swatches', role: 'radiogroup', 'aria-label': label },
      ...colours.map(([v, text, css]) => {
        const dot = el('span', { title: text });
        dot.style.setProperty('--dot', css);
        return el('label', {}, el('input', { type: 'radio', name, value: v, checked: v === value, 'aria-label': text, onchange: () => on(v) }), dot);
      }),
    ),
  );
}

// home: where a tap on the value brings it back to
export function slider(label, { min = 0, max = 1, step = 0.01, value, text = (v) => `${Math.round(v * 100)} %`, home }, on) {
  const own = id(),
    shown = home === undefined ? el('output') : button('', () => ((input.value = home), tell()), { title: `Back to: ${text(home)}` }),
    input = el('input', { type: 'range', id: own, min, max, step, value }),
    show = (v) => {
      shown.textContent = text(v);
      input.setAttribute('aria-valuetext', text(v));
      input.style.setProperty('--at', (v - min) / (max - min));
    },
    tell = () => {
      show(Number(input.value));
      on(Number(input.value));
    };
  input.addEventListener('input', () => tell());
  show(value);
  const row = el('div', { className: 'field slider' }, el('label', { htmlFor: own, className: 'label', textContent: label }), shown, input);
  row.put = (v) => {
    // from outside, while nobody holds it
    if (document.activeElement === input && input.matches(':active')) return;
    input.value = v;
    show(v);
  };
  return row;
}

export function toggle(label, value, on, hint) {
  const own = id(),
    input = el('input', { type: 'checkbox', id: own, checked: value, role: 'switch', onchange: () => on(input.checked) });
  const row = el(
    'div',
    { className: 'field toggle' },
    el('label', { htmlFor: own }, el('span', { className: 'label', textContent: label }), hint && el('small', { textContent: hint })),
    input,
  );
  row.put = (v) => (input.checked = v);
  return row;
}

// instead of the studio: a title, a text, and a button to try again
export function sorry(title, text, again = false) {
  const box = document.querySelector('main#sorry');
  box.querySelector('h1').textContent = title;
  box.querySelector('p').textContent = text;
  box.querySelector('button').hidden = !again;
  box.hidden = false;
  for (const id of ['bar', 'line', 'sheet', 'choices']) document.getElementById(id).hidden = true;
}
