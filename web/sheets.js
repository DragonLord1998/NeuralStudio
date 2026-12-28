// The five sheets. Each function gives what stands in one; `studio` (studio.js) holds everything that can be set, and does it at once.
import { button, choice, el, group, note, picks, slider, swatches, toggle } from './controls.js';

const EYES = [
  ['#5b7f8c', 'Grey blue'],
  ['#3f6f9a', 'Blue'],
  ['#5f7a4a', 'Green'],
  ['#8a6a3a', 'Hazel'],
  ['#5a3a22', 'Brown'],
  ['#2c1c14', 'Dark brown'],
];
const HAIR = [
  ['', 'Own colour'],
  ['#0d0b0a', 'Black'],
  ['#2a1a12', 'Dark brown'],
  ['#4d3020', 'Brown'],
  ['#8a3f1f', 'Copper'],
  ['#a8814f', 'Dark blond'],
  ['#c9b391', 'Light blond'],
  ['#a9a7a4', 'Grey'],
];
const PUSHES = [
  ['Gently', 160],
  ['Firmly', 330],
  ['Hard', 750],
]; // newtons
const BY = {
  alex: [
    'Alex is by DragonLord1998 (',
    'CC BY 4.0',
    'https://creativecommons.org/licenses/by/4.0/',
    '). The head is a changed version of GNM by Google (Apache License 2.0).',
  ],
  sam: ['Sam was made with MakeHuman (', 'CC0', 'https://creativecommons.org/publicdomain/zero/1.0/', ').'],
};
const link = (text, href) => el('a', { textContent: text, href, target: '_blank', rel: 'noopener' });
const times = (v) => `${v.toFixed(2).replace(/0$/, '')} ×`,
  seconds = (v) => `${v.toFixed(1)} s`;

export const SHEETS = {
  character(studio) {
    const { set, person } = studio,
      hair = person?.drawing.hair,
      own = el('input', { type: 'file', accept: '.glb,model/gltf-binary', hidden: true, onchange: () => own.files[0] && studio.bring(own.files[0]) }),
      rest = person?.drawing.hairColour || '#3a2a20';
    return [
      'Character',
      choice('Who is at home', [['alex', 'Alex'], ['sam', 'Sam'], ...(set.own ? [['own', set.own.label]] : [])], set.who, (who) => studio.meet(who)),
      person &&
        slider(
          'Skin tone',
          {
            value: set.tone ?? person.drawing.tone,
            text: (v) => (v < 0.2 ? 'Very light' : v < 0.4 ? 'Light' : v < 0.6 ? 'Medium' : v < 0.8 ? 'Dark' : 'Very dark'),
          },
          (tone) => studio.look({ tone }),
        ),
      swatches(
        'Eyes',
        EYES.map(([c, name]) => [c, name, c]),
        set.iris,
        (iris) => studio.look({ iris }),
      ),
      hair &&
        swatches(
          'Hair',
          HAIR.map(([c, name]) => [c, name, c || rest]),
          set.hair,
          (hair) => studio.look({ hair }),
        ),
      group(
        'Your own character',
        note('Any .glb file with a skeleton: choose it, or drop it anywhere on the page. It stays on this device.'),
        button('Choose a file', () => own.click(), { className: 'wide' }),
        own,
      ),
      BY[set.who] && el('p', { className: 'note' }, BY[set.who][0], link(BY[set.who][1], BY[set.who][2]), BY[set.who][3]),
      el(
        'p',
        { className: 'note' },
        link('How the studio is made', 'https://github.com/DragonLord1998/NeuralStudio'),
        ', and ',
        link('the licences', 'https://github.com/DragonLord1998/NeuralStudio#licence'),
        ' of all its parts.',
      ),
    ];
  },

  body(studio) {
    const { set, person } = studio,
      per = (k) => (v) => studio.feel({ [k]: v }),
      breaths = el('p', { id: 'breaths', className: 'note' });
    breaths.put = ({ rate, litres, beat }) =>
      (breaths.textContent = `${Math.round(rate)} breaths a minute, ${litres.toFixed(1)} litres each, ${beat} heartbeats`);
    if (studio.breaths) breaths.put(studio.breaths);
    return [
      'Body',
      person?.flesh
        ? slider(
            'Softness',
            { value: set.soft, text: (v) => (v < 0.2 ? 'Firm' : v < 0.4 ? 'Rather firm' : v <= 0.6 ? 'Medium' : v <= 0.8 ? 'Soft' : 'Very soft') },
            (v) => studio.flesh(v),
          )
        : person && note('Soft parts are worked out beforehand, and only for Alex and Sam.'),
      person?.flesh && slider('Muscles', { max: 2, step: 0.05, value: set.muscles }, (v) => studio.muscles(v)),
      slider('Breath', { max: 2, step: 0.02, value: set.breath }, (v) => studio.breathe(v)),
      breaths,
      slider('Redness', { value: set.blood }, per('blood')),
      slider('Sweat', { value: set.sweat }, per('sweat')),
      slider('Wet', { value: set.wet }, per('wet')),
      slider('Cold', { value: set.cold }, per('cold')),
      note('Whoever works hard gets red and sweats without this; the sliders add to it.'),
    ];
  },

  clothes(studio) {
    const { person, set } = studio;
    return [
      'Clothes',
      person?.clothes
        ? picks(
            'What is worn',
            [
              { value: '', text: 'Suit only', picture: person.clothes.wardrobe.picture },
              ...person.clothes.outfits.map(({ id, name, group, colour, picture }) => ({ value: id, text: name, group, colour, picture })),
            ],
            person.clothes.has(set.wear) ? set.wear : '',
            (id) => studio.wear(id),
          )
        : note(
            set.who === 'own'
              ? 'Clothes are sewn for one body. There are some for Alex and Sam.'
              : 'The clothes are not here yet. If they do not come, load the page again.',
          ),
      note('With clothes on, the suit gives way to skin. Bust, hips and seat always stay covered.'),
      person?.clothes?.fabric &&
        el(
          'div',
          { className: 'stays' },
          slider(
            'Tightness',
            {
              ...person.clothes.limits,
              step: 1,
              value: person.clothes.tight,
              text: (v) => (v ? `${Math.abs(v)} % ${v > 0 ? 'tighter' : 'looser'}` : 'As cut'),
              home: 0,
            },
            (v) => (person.clothes.tight = v),
          ),
        ),
    ];
  },

  movement(studio) {
    const { set, moves } = studio;
    if (!moves) return ['Movement', note('The list appears as soon as the character is awake.')];
    const list = el('ul', { className: 'rows' }),
      none = note('No movement has that name.'),
      search = el('input', {
        type: 'search',
        className: 'search',
        placeholder: 'Search',
        'aria-label': 'Search movements',
        value: set.search,
        oninput: () => fill(),
      });
    const fill = () => {
      set.search = search.value;
      const words = search.value.toLowerCase().split(/\s+/).filter(Boolean),
        fit = moves.filter((m) => words.every((w) => `${m.label} ${m.name} ${studio.nameOf(m.thing)}`.toLowerCase().includes(w)));
      list.replaceChildren(
        ...fit.map((m) =>
          el(
            'li',
            {},
            el(
              'button',
              { type: 'button', 'data-move': m.name, 'aria-current': String(m.name === studio.doing?.name), onclick: () => studio.play(m) },
              el('span', { textContent: m.label }),
              m.thing && el('small', { textContent: studio.nameOf(m.thing) }),
            ),
          ),
        ),
      );
      none.hidden = fit.length > 0;
    };
    fill();
    return [
      'Movement',
      search,
      toggle('Repeat', set.loop, (v) => studio.pace({ loop: v })),
      slider('Speed', { min: 0.25, max: 2, step: 0.05, value: set.speed, text: times }, (v) => studio.pace({ speed: v })),
      slider('Blending', { min: 0.1, max: 2, step: 0.1, value: set.blend, text: seconds }, (v) => studio.pace({ blend: v })),
      group('Push', el('div', { className: 'pushes' }, ...PUSHES.map(([label, force]) => button(label, () => studio.push(force))))),
      list,
      none,
    ];
  },

  home(studio) {
    const { set, home, scene } = studio;
    if (!home) return ['Home', note('The flat is still loading.')];
    const room = studio.room(),
      seen = new Set(),
      // of four equal chairs one is enough
      things = home.plan.things.filter((t) => t.room === room && t.uses.length && !seen.has(t.name) && seen.add(t.name)),
      lamps = home.plan.rooms.find((r) => r.id === room)?.lights || [];
    return [
      'Home',
      choice(
        'Light outside',
        [
          ['day', 'Day'],
          ['evening', 'Evening'],
        ],
        set.light,
        (v) => studio.daylight(v),
      ),
      toggle('Live here', set.live, (v) => studio.live(v), 'Left alone, the character finds something to do.'),
      toggle('See the whole flat', scene.camera.outside, (v) => (scene.camera.leave(v), studio.refresh())),
      lamps.length > 0 &&
        group(
          `Lamps, ${home.rooms[room].name.toLowerCase()}`,
          ...lamps.map((l) => {
            const row = toggle(home.things[l].name, home.at(l, 'light') > 0.5, (v) => home.set(l, 'light', +v));
            row.dataset.lamp = l;
            return row;
          }),
        ),
      group(
        'What to do here',
        ...things.map((t) =>
          el(
            'details',
            { className: 'thing' },
            el('summary', {}, el('span', { textContent: t.name })),
            el(
              'ul',
              { className: 'rows' },
              ...t.uses.map((u) => el('li', {}, el('button', { type: 'button', textContent: u.label, onclick: () => studio.use(t.id, u.do) }))),
            ),
          ),
        ),
        !things.length && note('Nothing in this room.'),
      ),
      group(
        'Which home',
        choice(
          'Which home',
          [
            ['flat', 'Flat'],
            ['cabin', 'Cabin'],
          ],
          set.home,
          (v) => studio.move(v),
        ),
      ),
    ];
  },
};
