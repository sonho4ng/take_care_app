import type { Property } from './types';

// Demo property using the public sample panoramas of Photo Sphere Viewer.
// Positions are illustrative: hosts place the real ones in the editor.
const IMG = (n: number) => `https://photo-sphere-viewer-data.netlify.app/assets/tour/key-biscayne-${n}.jpg`;
const PI = Math.PI;

export const SAMPLE_PROPERTY: Property = {
  version: 1,
  code: 'DEMO',
  name: 'Seaside Villa (demo)',
  address: '12 Palm Road',
  welcome: 'Welcome! Tap the arrows to walk around, or search a question at the top.',
  scenes: [
    {
      id: 's1', name: 'Main road', image: IMG(1), startYaw: 0, startPitch: 0,
      links: [{ id: 'l1', to: 's2', yaw: 0.3, pitch: -0.25 }],
      hotspots: [
        {
          id: 'h-parking', name: 'Parking', type: 'parking', yaw: -1.2, pitch: -0.15,
          faqs: [{ id: 'f1', question: 'Where can I park?', answer: 'Park motorbikes inside the gate. Cars can park along this road after 6 PM.' }],
        },
      ],
    },
    {
      id: 's2', name: 'Path to the villa', image: IMG(2), startYaw: 0, startPitch: 0,
      links: [
        { id: 'l2', to: 's3', yaw: 0.1, pitch: -0.25 },
        { id: 'l3', to: 's1', yaw: PI, pitch: -0.25 },
      ],
      hotspots: [
        {
          id: 'h-trash', name: 'Trash bins', type: 'trash', yaw: 1.4, pitch: -0.2,
          faqs: [
            { id: 'f2', question: 'Where do I throw the trash?', answer: 'Put tied bags in the green bins here. Collection is every evening.' },
            { id: 'f3', question: 'Where are the trash bags?', answer: 'Under the kitchen sink.' },
          ],
        },
      ],
    },
    {
      id: 's3', name: 'Front gate', image: IMG(3), startYaw: 0, startPitch: 0,
      links: [
        { id: 'l4', to: 's4', yaw: -0.2, pitch: -0.25 },
        { id: 'l5', to: 's2', yaw: PI, pitch: -0.25 },
      ],
      hotspots: [
        {
          id: 'h-lockbox', name: 'Key lockbox', type: 'lockbox', yaw: 0.6, pitch: 0,
          faqs: [
            { id: 'f4', question: 'How do I get the key?', answer: 'Enter the 4-digit code from your booking message and slide the cover down.' },
            { id: 'f5', question: 'Where do I leave the key at check-out?', answer: 'Put the key back in the lockbox and scramble the code.' },
          ],
        },
      ],
    },
    {
      id: 's4', name: 'Living room', image: IMG(4), startYaw: 0, startPitch: 0,
      links: [
        { id: 'l6', to: 's5', yaw: 1.0, pitch: -0.25 },
        { id: 'l7', to: 's3', yaw: PI, pitch: -0.25 },
      ],
      hotspots: [
        {
          id: 'h-remote', name: 'TV & AC remotes', type: 'remote', yaw: -0.8, pitch: -0.3,
          faqs: [
            { id: 'f6', question: 'The remote battery is dead. Where are spare batteries?', answer: 'Spare AA batteries are in the top drawer under the TV.' },
            { id: 'f7', question: 'Which remote is for which device?', answer: 'Black remote: TV.\nWhite remote: air conditioner.' },
          ],
        },
        {
          id: 'h-wifi', name: 'Wi-Fi router', type: 'wifi', yaw: 2.2, pitch: 0.1,
          faqs: [
            { id: 'f8', question: 'What is the Wi-Fi name and password?', answer: 'Network: SeasideVilla\nPassword: sunshine2026' },
            { id: 'f9', question: 'The Wi-Fi is not working.', answer: 'Unplug the router, wait 10 seconds and plug it back in.' },
          ],
        },
      ],
    },
    {
      id: 's5', name: 'Laundry corner', image: IMG(5), startYaw: 0, startPitch: 0,
      links: [{ id: 'l8', to: 's4', yaw: PI, pitch: -0.25 }],
      hotspots: [
        {
          id: 'h-washer', name: 'Washing machine', type: 'washer', yaw: 0.5, pitch: -0.25,
          faqs: [
            { id: 'f10', question: 'How do I use the washing machine?', answer: 'Load clothes, add detergent to the drawer, choose QUICK WASH and press START.' },
            { id: 'f11', question: 'Where is the detergent?', answer: 'In the cabinet above the washing machine.' },
          ],
        },
        {
          id: 'h-breaker', name: 'Circuit breaker', type: 'breaker', yaw: -1.5, pitch: 0.2,
          faqs: [{ id: 'f12', question: 'The power went out.', answer: 'Open this box and switch all breakers back up. If it trips again, call the host.' }],
        },
      ],
    },
  ],
  routes: [{ id: 'r1', name: 'Way in from the main road', sceneIds: ['s1', 's2', 's3', 's4'] }],
};
