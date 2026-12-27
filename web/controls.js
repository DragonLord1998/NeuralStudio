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

export function slider(label, { min = 0, max = 1, step = 0.01, value, text = (v) => `${Math.round(v * 100)} %` }, on) {
  const own = id(),
    shown = el('output', { textContent: text(value) }),
    input = el('input', { type: 'range', id: own, min, max, step, value }),
    fill = () => input.style.setProperty('--at', (input.value - min) / (max - min));
  input.setAttribute('aria-valuetext', text(value));
  input.addEventListener('input', () => {
    const v = Number(input.value);
    shown.textContent = text(v);
    input.setAttribute('aria-valuetext', text(v));
    fill();
    on(v);
  });
  fill();
  const row = el('div', { className: 'field slider' }, el('label', { htmlFor: own, className: 'label', textContent: label }), shown, input);
  row.put = (v) => {
    // from outside, while nobody holds it
    if (document.activeElement === input && input.matches(':active')) return;
    input.value = v;
    shown.textContent = text(v);
    fill();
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
  box.querySelector('button').onclick = () => location.reload();
  box.hidden = false;
  for (const id of ['bar', 'line', 'sheet', 'choices']) document.getElementById(id).hidden = true;
}
