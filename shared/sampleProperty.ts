import { defaultRequestSettings } from './requests';
import { defaultQuickInfo } from './tree';
import type { Entity, EntityType, Faq, Img, Pin, Property, View } from './types';

// Demo stay. Photos (Pexels, free licence) are served next to the guest page as WebP in several sizes (host-web/public/demo/).
const img = (file: string, w: number, h: number, sizes: number[]): Img => ({
  w,
  h,
  src: sizes.map((s) => ({ w: s, url: `demo/${file}-${s}.webp` })),
});
const WIDE = [320, 1280, 2400];
const EXTRA = { website: '', hours: '', tags: [] as string[], offer: '', bookable: false };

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

// ---- laundry ----
const detergent = ent('Detergent drawer', 'point', 'Pull the drawer out. Liquid detergent goes in the main compartment, softener in the small one on the right. Detergent and softener are in the cabinet above the machines.');
const dial = ent('Program dial', 'point', 'QUICK WASH: 30 minutes, for light clothes. COTTON: towels and bed linen. DELICATES: swimwear.');
const start = ent('Start / Pause', 'point', 'Press START. The door locks during the wash and unlocks about 2 minutes after the end.');
const washer = ent(
  'Washing machine',
  'washer',
  'Front-loading washer (right). Free for guests; detergent is provided.',
  [
    faq('How do I use the washing machine?', 'Put detergent in the drawer, choose a program on the dial and press START.'),
    faq('The door will not open.', 'Wait 2 minutes after the program ends. If it is still locked, choose SPIN and press START, then try again.'),
  ],
  [detergent, dial, start],
);
washer.views = [view('Control panel', img('washer-panel', 2400, 1600, WIDE), [[detergent, 0.56, 0.55], [dial, 0.68, 0.77], [start, 0.9, 0.92]])];

const dryer = ent('Dryer', 'other', 'Tumble dryer (left). Clean the lint filter inside the door before each use.', [faq('How long does drying take?', 'About 60 minutes for a full load on NORMAL. Swimwear should be hung to dry.')]);
const supplies = ent('Laundry supplies', 'other', 'Detergent, softener, pegs and spare hangers are in the cabinets above the machines.');
const utilitySink = ent('Utility sink', 'other', 'For rinsing sandy swimwear and beach shoes, so the bathrooms stay clean.');
const breaker = ent('Circuit breaker', 'breaker', 'Grey box on the wall behind the laundry door. The yellow switch is the main breaker.', [faq('The power went out.', 'Open the box behind the laundry door and switch all breakers back up. If it trips again, send a "Power problem" request.')]);
const laundry = ent('Laundry room', 'room', 'Washer, dryer and supplies. Behind the kitchen, through the side door.', [], [washer, dryer, supplies, utilitySink, breaker]);
laundry.views = [view('Overview', img('laundry', 2400, 1600, WIDE), [[washer, 0.52, 0.48], [dryer, 0.39, 0.52], [supplies, 0.57, 0.15], [utilitySink, 0.82, 0.56]])];

// ---- kitchen ----
const iceWater = ent('Water & ice dispenser', 'point', 'Filtered drinking water and ice. Press the glass gently against the lever.', [faq('Is the tap water drinkable?', 'Please drink the filtered water from the fridge dispenser, not the tap water.')]);
const freezer = ent('Freezer drawer', 'point', 'Bottom drawer, -18°C. Ice trays and ice packs for the cooler box are inside.');
const tempControl = ent('Temperature control', 'point', 'Set to 4 — please leave it there.', [faq('The fridge is not cold enough.', 'Turn the control to 5 and keep the doors closed for an hour.')]);
const freeDrinks = ent('Welcome drinks', 'point', 'Water and soft drinks on the door shelves are free for guests.');
const crisper = ent('Vegetable drawers', 'point', 'Free for your fruit and vegetables. Please empty them at check-out.');
const fridge = ent(
  'Fridge',
  'fridge',
  'French-door fridge with water and ice dispenser.',
  [faq('Can I use the food in the fridge?', 'The drinks in the door are free. Anything else you find was left by the cleaning team for the next guests.')],
  [iceWater, freezer, tempControl, freeDrinks, crisper],
);
fridge.views = [
  view('Front', img('fridge-front', 650, 1127, [185, 650]), [[iceWater, 0.62, 0.28], [freezer, 0.66, 0.74]]),
  view('Inside', img('fridge-inside', 1600, 2400, [213, 853, 1600]), [[tempControl, 0.47, 0.13], [freeDrinks, 0.88, 0.62], [crisper, 0.48, 0.82]]),
];

const stove = ent('Gas stove & oven', 'kitchen', 'Four gas burners and an oven. Pans and baking trays are in the drawer under the oven.', [
  faq('How do I light the stove?', 'Push the knob in and turn it left; hold it pressed for 3 seconds until the flame stays on.'),
  faq('How do I use the oven?', 'Press BAKE, enter the temperature, then press START. It beeps when it is hot.'),
]);
const microwave = ent('Microwave', 'other', 'Press +30 SEC to start straight away; each press adds 30 seconds. Please do not put metal or foil inside.');
const coffee = ent('Coffee & toaster', 'other', 'Vietnamese coffee filters, ground coffee and condensed milk are in the cabinet above the toaster.');
const trash = ent('Trash & recycling', 'trash', 'Cabinet next to the fridge: left bin general waste, right bin recycling. Spare bags are in the same cabinet.', [faq('Where do I take full bags?', 'To the green bins at the gate. Collection is every evening at 19:00.')]);
const kitchen = ent('Kitchen', 'kitchen', 'Fully equipped kitchen: cookware, knives, cutlery, dishwasher tablets and basics like salt, oil and fish sauce.', [], [fridge, stove, microwave, coffee, trash]);
kitchen.views = [view('Overview', img('kitchen', 2400, 1600, WIDE), [[fridge, 0.81, 0.4], [stove, 0.42, 0.66], [microwave, 0.39, 0.22], [coffee, 0.6, 0.52], [trash, 0.66, 0.74]])];

// ---- living room ----
const tv = ent('Smart TV', 'tv', '55" smart TV with Netflix and YouTube.', [faq('How do I watch Netflix / YouTube?', 'Press HOME on the black remote and choose the app. Please log out of your accounts before you leave.'), faq('The TV shows "No signal".', 'Press INPUT and select HDMI 1.')]);
const ac = ent('Air conditioner', 'ac', 'Use the white remote. 25–26°C is comfortable and quiet.', [faq('How do I turn on the air conditioner?', 'Press POWER on the white remote, then set MODE to COOL.'), faq('Water is dripping from the AC.', 'Turn it off and send an "AC problem" request — the host will send a technician.')]);
const remotes = ent('Remotes', 'remote', 'In the left drawer of the TV cabinet. Black: TV. White: air conditioner.', [faq('The remote battery is dead.', 'Spare AA batteries are in the same drawer.')]);
const wifi = ent('Wi-Fi router', 'wifi', 'Inside the TV cabinet, right side.\nNetwork: `SunsetVilla`\nPassword: `sunny2026`', [faq('The Wi-Fi is not working.', 'Unplug the router, wait 10 seconds and plug it back in. Still down after 3 minutes? Send a "Wi-Fi problem" request.')]);
const sofa = ent('Sofa bed', 'other', 'The left sofa unfolds into a double bed. Sheets and pillows are in the bedroom wardrobe.');
const living = ent('Living room', 'living_room', 'TV, air conditioning and Wi-Fi. The glass doors open onto the pool terrace.', [], [tv, ac, remotes, wifi, sofa]);
living.views = [view('Overview', img('living', 2400, 1602, WIDE), [[tv, 0.18, 0.43], [ac, 0.68, 0.12], [remotes, 0.24, 0.74], [wifi, 0.06, 0.8], [sofa, 0.6, 0.68]])];

// ---- outside ----
const poolRules = ent('Pool rules', 'point', 'Open 7:00–22:00. No glass by the pool. Children must be with an adult at all times.');
const poolTowels = ent('Pool towels', 'point', 'Striped towels in the basket by the loungers. Please do not use the bathroom towels at the pool.');
const pool = ent('Private pool', 'other', 'Salt-water pool, 1.4 m deep everywhere. Cleaned every morning at 8:00.', [faq('Is the pool heated?', 'No, it is about 27°C most of the year.'), faq('The pool lights do not turn on.', 'The switch is next to the living room glass door, labelled POOL.')], [poolRules, poolTowels]);
const terrace = ent('Terrace & loungers', 'other', 'Sun loungers and two umbrellas. Please close the umbrellas when it is windy or at night.');
const bedrooms = ent('Bedrooms', 'bedroom', 'Upstairs: two double bedrooms with their own bathrooms and balconies. Extra blankets are in the wardrobes.', [faq('Where are extra pillows?', 'On the top shelf of each wardrobe.')]);
const lockbox = ent('Key lockbox', 'lockbox', 'On the wall next to the front gate.', [faq('How do I get the key?', 'Enter the 4-digit code from your booking message and slide the cover down.'), faq('Where do I leave the key at check-out?', 'Put the key back in the lockbox and scramble the code.')]);
const bins = ent('Trash bins', 'trash', 'Outside the front gate. Green: general waste. Blue: recycling.');
const parking = ent('Parking', 'parking', 'Two cars or several motorbikes inside the gate.');

const root = ent('Sunset Pool Villa', 'house', 'A two-storey villa with a private pool, 10 minutes on foot from the beach.', [], [living, kitchen, laundry, pool, terrace, bedrooms, lockbox, bins, parking]);
root.views = [
  view('Pool side', img('house', 2400, 1600, WIDE), [[living, 0.52, 0.5], [kitchen, 0.73, 0.47], [laundry, 0.83, 0.56], [pool, 0.5, 0.72], [terrace, 0.3, 0.56], [bedrooms, 0.66, 0.27]]),
];

export const SAMPLE_PROPERTY: Property = {
  version: 2,
  lang: 'en',
  code: 'DEMO',
  name: 'Sunset Pool Villa (demo)',
  address: '12 Palm Road',
  welcome: 'Welcome to Sunset Pool Villa! Tap anything on the photo to see how it works, or search at the top. Need something? Tap Requests and we will take care of it.',
  wayInVideo: null,
  info: {
    ...defaultQuickInfo(),
    wifiName: 'SunsetVilla',
    wifiPassword: 'sunny2026',
    doorCode: '4821',
    checkIn: '14:00',
    checkOut: '11:00',
    phone: '0901234567',
    zalo: '0901234567',
  },
  requests: defaultRequestSettings(),
  houseRules: ['No pets', 'No parties or events', 'Please do not damage furniture or equipment', 'Quiet hours from 10 PM to 7 AM', 'No smoking inside the house'],
  checkoutItems: ['Turn off the air conditioning and the lights', 'Put the rubbish in the bin outside', 'Leave the keys on the table'],
  nearby: [
    { id: 'n-demo-grab', kind: 'transport', name: 'Grab / Be', description: 'Book a car or motorbike in the Grab or Be app. Pick-up point: "Sunset Pool Villa, 12 Palm Road".', distance: '', address: '', mapUrl: '', phone: '', image: null, ...EXTRA, website: 'https://www.grab.com/vn/en/' },
    { id: 'n-demo-bike', kind: 'transport', name: 'Minh Motorbike Rental', description: 'Automatic scooters from 150,000 VND/day, helmets included. They bring the bike to the house.', distance: '3 min walk', address: '20 Palm Road', mapUrl: '', phone: '0909111222', image: null, ...EXTRA },
    { id: 'n-demo-mart', kind: 'essentials', name: 'Circle K', description: 'Convenience store with an ATM inside. Snacks, drinks, SIM cards.', distance: '2 min walk', address: '15 Palm Road', mapUrl: '', phone: '', image: null, ...EXTRA, hours: 'Open 24/7', tags: ['ATM'] },
    { id: 'n-demo-pharmacy', kind: 'essentials', name: 'Long Châu Pharmacy', description: 'Medicine, sunscreen, first aid.', distance: '4 min walk', address: '3 Market Street', mapUrl: '', phone: '', image: null, ...EXTRA, hours: '7:00–22:00' },
    { id: 'n-demo-pho', kind: 'eat', name: 'Phở Hồng', description: 'Beef noodle soup for breakfast. Try the "tái nạm". About 50,000 VND.', distance: '5 min walk', address: '5 Market Street', mapUrl: '', phone: '', image: null, ...EXTRA, hours: '6:00–10:00', tags: ['Local favourite'] },
    { id: 'n-demo-seafood', kind: 'eat', name: 'Sea Breeze Seafood', description: 'Fresh seafood by the beach, choose from the tanks.', distance: '8 min by motorbike', address: 'Beach Road', mapUrl: '', phone: '', image: null, ...EXTRA, hours: '16:00–22:00', offer: '10% off for our guests', bookable: true },
    { id: 'n-demo-cafe', kind: 'drink', name: 'Salt Coffee Corner', description: 'Vietnamese salt coffee and coconut coffee. Quiet, good Wi-Fi.', distance: '2 min walk', address: '8 Palm Road', mapUrl: '', phone: '', image: null, ...EXTRA },
    { id: 'n-demo-beach', kind: 'play', name: 'Long Beach', description: 'Clean sandy beach, best at sunset. Sunbeds 50,000 VND.', distance: '10 min walk', address: '', mapUrl: '', phone: '', image: null, ...EXTRA },
  ],
  mapUrl: '',
  arrival: 'From the airport: about 30 minutes by Grab (around 250,000 VND). Show the driver the address above.\nBy bus: take bus 86 to the last stop, then walk 10 minutes.',
  host: { name: 'Lan', photo: null, brand: 'Sunset Homes', email: '', website: '', facebook: '', instagram: '' },
  tips: [
    { id: 't-demo-power', title: 'Power sockets', text: 'Sockets are 220 V, type A and C (two flat or two round pins). Bring an adapter if your plug is different.' },
    { id: 't-demo-money', title: 'Money', text: 'Vietnamese dong (VND). Small shops and taxis take cash only; ATMs are at the convenience store nearby.' },
  ],
  perks: [
    { id: 'g-demo-water', text: 'Welcome fruit and water', minNights: 0, url: '' },
    { id: 'g-demo-sim', text: 'Free 4G SIM card', minNights: 3, url: '' },
  ],
  reviewLinks: [],
  idDocs: { enabled: false, note: '' },
  root,
};
