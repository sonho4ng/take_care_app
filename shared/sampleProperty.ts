import { defaultRequestSettings } from './requests';
import { defaultQuickInfo } from './tree';
import type { Entity, EntityType, Faq, Img, Pin, Property, View } from './types';

// Demo stay. Images are small SVG illustrations served next to the guest page (host-web/public/demo/).
const img = (file: string, w = 1600, h = 1000): Img => ({ w, h, src: [{ w, url: `demo/${file}` }] });

let n = 0;
const id = (p: string) => `${p}${++n}`;
const faq = (question: string, answer: string): Faq => ({ id: id('f'), question, answer });
const view = (label: string, image: Img, pins: [Entity, number, number][] = []): View => ({
  id: id('v'),
  label,
  image,
  pins: pins.map(([e, x, y]): Pin => ({ childId: e.id, x, y })),
});
function ent(name: string, type: EntityType, description = '', faqs: Faq[] = [], children: Entity[] = []): Entity {
  return { id: id('e'), name, type, description, faqs, views: [], children };
}

// ---- points / objects ----
const detergent = ent('Detergent drawer', 'point', 'Pull out the drawer. Liquid detergent goes in the left part, softener in the right part.');
const dial = ent('Program dial', 'point', 'Turn to QUICK for a 30-minute wash, COTTON for towels and sheets.');
const start = ent('Start button', 'point', 'Press and hold for 1 second. The door locks while washing.');
const washer = ent(
  'Washing machine',
  'washer',
  'Front-loading washer. Detergent is in the cabinet above it.',
  [faq('How do I use the washing machine?', 'Put detergent in the drawer, choose a program on the dial and press START.'), faq('Where can I dry my clothes?', 'Use the drying rack next to the washer.')],
  [detergent, dial, start],
);
washer.views = [view('Control panel', img('washer-panel.svg'), [[detergent, 0.116, 0.32], [dial, 0.5, 0.32], [start, 0.78, 0.56]])];

const breaker = ent('Circuit breaker', 'breaker', 'The yellow switch is the main breaker.', [faq('The power went out.', 'Open this box and switch all breakers back up. If it trips again, call the host.')]);
const rack = ent('Drying rack', 'other', 'Hang clothes here. Please fold it back after use.');
const laundry = ent('Laundry corner', 'room', 'Washer, breaker box and drying rack.', [], [washer, breaker, rack]);
laundry.views = [view('Overview', img('laundry.svg'), [[washer, 0.5, 0.56], [breaker, 0.184, 0.29], [rack, 0.806, 0.3]])];

const freezer = ent('Freezer', 'point', 'Top compartment, -18°C. Ice trays are on the left.');
const tempDial = ent('Temperature dial', 'point', 'Turn right for colder (1–7). It is set to 4 — please leave it there.', [faq('The fridge is not cold enough.', 'Turn the dial to 5 and keep the door closed for an hour.')]);
const freeDrinks = ent('Free drinks', 'point', 'Water and soft drinks on the door shelves are free for guests.');
const display = ent('Temperature display', 'point', 'Shows the fridge temperature. 3–5°C is normal.');
const fridge = ent(
  'Fridge',
  'fridge',
  'Two-door fridge. Please leave the bottom drawer for the next guests.',
  [faq('Can I use the food in the fridge?', 'Drinks in the door are free. Everything else belongs to the next guests.')],
  [display, freezer, tempDial, freeDrinks],
);
fridge.views = [
  view('Front', img('fridge-front.svg', 1000, 1250), [[display, 0.42, 0.196]]),
  view('Inside', img('fridge-inside.svg', 1000, 1250), [[freezer, 0.5, 0.176], [tempDial, 0.74, 0.368], [freeDrinks, 0.33, 0.66]]),
];

const stove = ent('Induction stove', 'kitchen', 'Only flat-bottom pans work on it. Pans are in the cabinet under the stove.', [faq('How do I use the stove?', 'Press and hold the power button, then use + / - to set the heat.')]);
const sink = ent('Sink & dish soap', 'other', 'Dish soap and sponges are next to the tap.');
const trash = ent('Trash bin', 'trash', 'Under the sink. Bags are in the same cabinet.', [faq('Where do I throw the trash?', 'Take full bags to the green bins outside the gate. Collection is every evening.')]);
const kitchen = ent('Kitchen', 'kitchen', 'Fully equipped kitchen.', [], [fridge, stove, sink, trash]);
kitchen.views = [view('Overview', img('kitchen.svg'), [[fridge, 0.178, 0.49], [stove, 0.494, 0.488], [sink, 0.756, 0.48], [trash, 0.75, 0.69]])];

const tv = ent('TV', 'tv', 'Smart TV with Netflix and YouTube.', [faq('How do I watch Netflix / YouTube?', 'Press HOME on the black remote and choose the app. Please log out before you leave.'), faq('The TV shows "No signal".', 'Press INPUT and select HDMI 1.')]);
const ac = ent('Air conditioner', 'ac', 'Use the white remote. 25°C is comfortable.', [faq('How do I turn on the air conditioner?', 'Press POWER on the white remote, then set MODE to COOL.')]);
const remotes = ent('Remotes', 'remote', 'Black remote: TV. White remote: air conditioner.', [faq('The remote battery is dead.', 'Spare AA batteries are in the drawer of this cabinet.')]);
const wifi = ent('Wi-Fi router', 'wifi', 'Network: SeasideVilla\nPassword: sunshine2026', [faq('The Wi-Fi is not working.', 'Unplug the router, wait 10 seconds and plug it back in.')]);
const living = ent('Living room', 'living_room', 'TV, air conditioning and Wi-Fi.', [], [tv, ac, remotes, wifi]);
living.views = [view('Overview', img('living.svg'), [[tv, 0.5, 0.39], [ac, 0.8, 0.165], [remotes, 0.48, 0.62], [wifi, 0.775, 0.655]])];

const lockbox = ent('Key lockbox', 'lockbox', 'Next to the door.', [faq('How do I get the key?', 'Enter the 4-digit code from your booking message and slide the cover down.'), faq('Where do I leave the key at check-out?', 'Put the key back in the lockbox and scramble the code.')]);
const bins = ent('Trash bins', 'trash', 'Green: general waste. Blue: recycling.');
const parking = ent('Motorbike parking', 'parking', 'Park inside the gate. Cars can park on the street after 6 PM.');

const root = ent('Seaside Villa', 'house', '', [], [living, kitchen, laundry, lockbox, bins, parking]);
root.views = [
  view('Front', img('house.svg'), [[living, 0.31, 0.5], [kitchen, 0.69, 0.5], [laundry, 0.5, 0.3], [lockbox, 0.57, 0.7], [bins, 0.86, 0.72], [parking, 0.14, 0.66]]),
];

export const SAMPLE_PROPERTY: Property = {
  version: 2,
  lang: 'en',
  code: 'DEMO',
  name: 'Seaside Villa (demo)',
  address: '12 Palm Road',
  welcome: 'Welcome! Tap a room on the photo, or search for anything at the top.',
  wayInVideo: null,
  info: {
    ...defaultQuickInfo(),
    wifiName: 'SeasideVilla',
    wifiPassword: 'sunny2026',
    doorCode: '4821',
    checkIn: '14:00',
    checkOut: '11:00',
    phone: '0901234567',
    zalo: '0901234567',
  },
  requests: defaultRequestSettings(),
  checkoutItems: ['Turn off the air conditioning and the lights', 'Put the rubbish in the bin outside', 'Leave the keys on the table'],
  nearby: [
    { id: 'n-demo-grab', kind: 'transport', name: 'Grab / Be', description: 'Book a car or motorbike in the Grab or Be app. Pick-up point: "Seaside Villa, 12 Palm Road".', distance: '', address: '', mapUrl: '', phone: '', image: null },
    { id: 'n-demo-bike', kind: 'transport', name: 'Minh Motorbike Rental', description: 'Automatic scooters from 150,000 VND/day, helmets included. They bring the bike to the house.', distance: '3 min walk', address: '20 Palm Road', mapUrl: '', phone: '0909111222', image: null },
    { id: 'n-demo-pho', kind: 'eat', name: 'Phở Hồng', description: 'Beef noodle soup for breakfast, 6:00–10:00. Try the "tái nạm". About 50,000 VND.', distance: '5 min walk', address: '5 Market Street', mapUrl: '', phone: '', image: null },
    { id: 'n-demo-seafood', kind: 'eat', name: 'Sea Breeze Seafood', description: 'Fresh seafood by the beach, choose from the tanks. Open 16:00–22:00.', distance: '8 min by motorbike', address: 'Beach Road', mapUrl: '', phone: '', image: null },
    { id: 'n-demo-cafe', kind: 'drink', name: 'Salt Coffee Corner', description: 'Vietnamese salt coffee and coconut coffee. Quiet, good Wi-Fi.', distance: '2 min walk', address: '8 Palm Road', mapUrl: '', phone: '', image: null },
    { id: 'n-demo-beach', kind: 'play', name: 'Long Beach', description: 'Clean sandy beach, best at sunset. Sunbeds 50,000 VND.', distance: '10 min walk', address: '', mapUrl: '', phone: '', image: null },
  ],
  root,
};
