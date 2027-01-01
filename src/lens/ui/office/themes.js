// The looks of the drawn room. The first is the brand: black, graphite and orange. They never reach the page around it.
// and what each state looks and reads like.

const floors = (...pairs) => pairs;
export const THEMES = {
  maverick: { name: 'Maverick', dark: true, paper: '#070707', ink: '#050505', plate: '#151515', label: '#F7F7F5', edge: '#3A3A37', plain: true, card: '#F3EFE8', grass: '#101010', leaf: '#5C6B3A', leaf2: '#8A9A55', wood: '#A8683A', wood2: '#6B4025', hall: '#232220', metal: '#8B8B86', wall: '#33312E', sky: ['#1B1B1E', '#B54A08'], sun: '#FFB15A', hill: '#0E0E0E', night: false, sofa: '#C84E00', checker: '#39342E', floors: floors(['#3A2A1E', '#4C3422'], ['#2C2C2A', '#393936'], ['#2A2D32', '#363B42'], ['#322B28', '#433832'], ['#3B3020', '#4D3E27'], ['#272E2B', '#333D39']) },
  daylight: { name: 'Daylight', dark: false, paper: '#FAF6EF', ink: '#26282F', card: '#FFFDF8', grass: '#E3F0CF', leaf: '#4E9F47', leaf2: '#8CCB6A', wood: '#E3B27A', wood2: '#B97B45', hall: '#FBEBD6', metal: '#D5D9DF', wall: '#FFFFFF', sky: ['#8FD0FA', '#DDF2FE'], sun: '#FFD25C', hill: '#F2DDBE', night: false, sofa: '#C9B3F5', checker: '#F9E4A6', floors: floors(['#FDE9DB', '#F9CDB6'], ['#E9F4D5', '#CDE8B4'], ['#E4F0FC', '#BFDDF8'], ['#EFE6FC', '#D7C5F6'], ['#FFF3CF', '#F9DF93'], ['#E0F4EF', '#B4E2D7']) },
  sunset: { name: 'Golden hour', dark: false, paper: '#FDE8D4', ink: '#3E2430', card: '#FFF7EC', grass: '#EBCF9E', leaf: '#7B8F3C', leaf2: '#B4B556', wood: '#DE9D63', wood2: '#A5623A', hall: '#F9D2AE', metal: '#DCC7C0', wall: '#FFEBD8', sky: ['#F5815C', '#FFD08A'], sun: '#FFF0B8', hill: '#8F4A62', night: false, sofa: '#E58C77', checker: '#F6C97E', floors: floors(['#FBCBB0', '#F2A285'], ['#F4DDA2', '#E5C272'], ['#EBC8D2', '#D99FB3'], ['#DDC3E4', '#C29BCF'], ['#FCDD9B', '#F2BE63'], ['#E4D5A8', '#CBB77A']) },
  night: { name: 'Night shift', dark: true, paper: '#141210', ink: '#EDE6DA', card: '#26221F', grass: '#1E2A19', leaf: '#4E8F4C', leaf2: '#74B35E', wood: '#B07B49', wood2: '#7A4F2D', hall: '#2E241B', metal: '#7B7F88', wall: '#332C28', sky: ['#131A3C', '#3B2C63'], sun: '#FFF1C4', hill: '#0E1228', night: true, sofa: '#6B53A8', checker: '#4A3C1E', floors: floors(['#43291F', '#5E3626'], ['#27361F', '#36502A'], ['#1F3147', '#294766'], ['#33264E', '#46346B'], ['#42361A', '#5E4C20'], ['#1C3B37', '#26544C']) },
  blueprint: { name: 'Blueprint', dark: true, paper: '#123A6B', ink: '#EAF4FF', card: '#1A4A85', grass: '#154377', leaf: '#3E7FC4', leaf2: '#66A3E0', wood: '#2C64A8', wood2: '#20528F', hall: '#174680', metal: '#5B8FCB', wall: '#1D5192', sky: ['#0F3160', '#2D6BB3'], sun: '#FFD9A8', hill: '#0E2C56', night: true, sofa: '#3971B8', checker: '#1F5596', floors: floors(['#1A4B88', '#225A9F'], ['#1B4F86', '#24609C'], ['#1C4A90', '#2558A6'], ['#244891', '#3057A8'], ['#1E5088', '#28609B'], ['#18528A', '#21639D']) }
};

export const STATES = {
  thinking: { label: 'Thinking', color: '#8B5CF6', desk: true, sign: 'dots' }, reading: { label: 'Reading', color: '#3B82F6', desk: true, sign: 'eye' }, writing: { label: 'Writing', color: '#FF6B00', desk: true, sign: 'pen' },
  running: { label: 'Running a command', color: '#22A55A', desk: true, sign: 'gear' }, browsing: { label: 'On the web', color: '#0EA5A0', desk: true, sign: 'eye' }, meeting: { label: 'In a meeting', color: '#DB5A8D', sign: 'talk' },
  waiting: { label: 'Waiting for teammates', color: '#8A8F9C', desk: true, sign: 'glass' }, 'needs-you': { label: 'Needs you', color: '#F0A400', sign: 'hand' }, error: { label: 'Something failed', color: '#E03E36', desk: true, sign: 'alert' },
  idle: { label: 'Free', color: '#A7A49C' }, off: { label: 'Off duty', color: '#6F6C66', desk: true, sign: 'zzz' }
};
export const WORKING = new Set(['thinking', 'reading', 'writing', 'running', 'browsing', 'meeting']);

const parse = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16));
export function mix(a, b, amount) { const from = parse(a), to = parse(b); return `#${from.map((value, i) => Math.round(value + (to[i] - value) * amount).toString(16).padStart(2, '0')).join('')}`; }
export const alpha = (hex, value) => `rgba(${parse(hex).join(',')},${value})`;
