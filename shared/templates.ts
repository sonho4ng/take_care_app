import type { ObjectType } from './types';

export interface ObjectTemplate {
  label: string;
  icon: string;
  questions: { question: string; answer: string }[];
}

// Common guest questions per object type. Hosts load these and edit the answers.
export const OBJECT_TEMPLATES: Record<ObjectType, ObjectTemplate> = {
  remote: {
    label: 'Remote control',
    icon: '🎛️',
    questions: [
      { question: 'The remote battery is dead. Where are spare batteries?', answer: 'Spare AA batteries are in the top drawer under the TV.' },
      { question: 'Which remote is for which device?', answer: 'Black remote: TV. White remote: air conditioner.' },
    ],
  },
  tv: {
    label: 'TV',
    icon: '📺',
    questions: [
      { question: 'How do I watch Netflix / YouTube?', answer: 'Press HOME on the remote and choose the app. Please log out before you leave.' },
      { question: 'The TV shows "No signal".', answer: 'Press INPUT on the remote and select HDMI 1.' },
    ],
  },
  ac: {
    label: 'Air conditioner',
    icon: '❄️',
    questions: [
      { question: 'How do I turn on the air conditioner?', answer: 'Use the white remote, press POWER, then set MODE to COOL. Recommended: 25°C.' },
      { question: 'The air conditioner is not cold.', answer: 'Check MODE is COOL (snowflake icon) and close windows and doors.' },
    ],
  },
  washer: {
    label: 'Washing machine',
    icon: '🧺',
    questions: [
      { question: 'How do I use the washing machine?', answer: 'Load clothes, add detergent to the drawer, choose QUICK WASH and press START.' },
      { question: 'Where is the detergent?', answer: 'In the cabinet above the washing machine.' },
      { question: 'Where can I dry my clothes?', answer: 'Use the drying rack on the balcony.' },
    ],
  },
  water_heater: {
    label: 'Water heater',
    icon: '🚿',
    questions: [
      { question: 'There is no hot water.', answer: 'Turn on the water heater switch outside the bathroom and wait 15 minutes.' },
    ],
  },
  wifi: {
    label: 'Wi-Fi router',
    icon: '📶',
    questions: [
      { question: 'What is the Wi-Fi name and password?', answer: 'Network: MyHome  Password: welcome123' },
      { question: 'The Wi-Fi is not working.', answer: 'Unplug the router, wait 10 seconds and plug it back in.' },
    ],
  },
  breaker: {
    label: 'Circuit breaker',
    icon: '⚡',
    questions: [
      { question: 'The power went out.', answer: 'Open the breaker box and switch all breakers back up. If it trips again, contact the host.' },
    ],
  },
  lockbox: {
    label: 'Key lockbox',
    icon: '🔑',
    questions: [
      { question: 'How do I get the key?', answer: 'Enter the code from your booking message on the lockbox and slide it down.' },
      { question: 'Where do I leave the key at check-out?', answer: 'Put the key back in the lockbox and scramble the code.' },
    ],
  },
  kitchen: {
    label: 'Kitchen',
    icon: '🍳',
    questions: [
      { question: 'How do I use the stove?', answer: 'Press and hold the power button, then use + / - to set the heat.' },
      { question: 'Where are the pots and pans?', answer: 'In the cabinet under the stove.' },
    ],
  },
  trash: {
    label: 'Trash',
    icon: '🗑️',
    questions: [
      { question: 'Where do I throw the trash?', answer: 'Put bags in the bins by the gate. Collection is every evening.' },
      { question: 'Where are the trash bags?', answer: 'Under the kitchen sink.' },
    ],
  },
  parking: {
    label: 'Parking',
    icon: '🅿️',
    questions: [
      { question: 'Where can I park?', answer: 'Park motorbikes inside the gate. Cars can park on the street after 6 PM.' },
    ],
  },
  other: {
    label: 'Other',
    icon: '📍',
    questions: [],
  },
};

export const OBJECT_TYPES = Object.keys(OBJECT_TEMPLATES) as ObjectType[];
