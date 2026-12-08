// Line icons for the host screens: the same Lucide set as the guest pages (no emoji, which look
// different on every computer and phone). Emoji the host picked themselves are still shown as they are.
import {
  ChartColumn,
  ClipboardCopy,
  Ellipsis,
  Eye,
  EyeOff,
  FileJson,
  Hourglass,
  ImagePlus,
  Image as ImageIcon,
  Languages,
  Laptop,
  ListTree,
  LogOut,
  Package,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Share2,
  Siren,
  SquarePen,
  ThumbsUp,
  Trash2,
  Upload,
  Download,
  User,
  Users,
  Video,
  WandSparkles,
  Wrench,
  CircleX,
  Sofa,
  Link,
  Zap,
} from 'lucide-static';
import { I, svg, typeIcon } from './viewer/icons';
import type { NearbyKind } from '../../shared/types';

export { requestIcon, typeIcon } from './viewer/icons';

export const H = {
  ...I,
  stats: svg(ChartColumn),
  copyText: svg(ClipboardCopy),
  more: svg(Ellipsis),
  eye: svg(Eye),
  ignored: svg(EyeOff),
  json: svg(FileJson),
  waiting: svg(Hourglass),
  addPhoto: svg(ImagePlus),
  photos: svg(ImageIcon),
  translate: svg(Languages),
  computer: svg(Laptop),
  tree: svg(ListTree),
  signOut: svg(LogOut),
  parcel: svg(Package),
  edit: svg(Pencil),
  plus: svg(Plus),
  undo: svg(RotateCcw),
  find: svg(Search),
  settings: svg(Settings),
  share: svg(Share2),
  urgent: svg(Siren),
  details: svg(SquarePen),
  thumbsUp: svg(ThumbsUp),
  trash: svg(Trash2),
  upload: svg(Upload),
  download: svg(Download),
  user: svg(User),
  users: svg(Users),
  video: svg(Video),
  magic: svg(WandSparkles),
  wrench: svg(Wrench),
  no: svg(CircleX),
  rooms: svg(Sofa),
  linked: svg(Link),
  zap: svg(Zap),
};
export type IconName = keyof typeof H;

/** Icon of a kind of nearby place. */
export const NEARBY_ICON: Record<NearbyKind, string> = {
  transport: I.transport,
  essentials: I.essentials,
  eat: I.eat,
  drink: I.drink,
  play: I.fun,
};

/** Icon of a place / object in the tree, in a span so it lines up with text. */
export const entityIcon = (type: string) => `<span class="ei">${typeIcon(type)}</span>`;

/** Static buttons in index.html: <button data-ic="users">Guests</button> gets its icon in front. */
export function iconizeStatic(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>('[data-ic]').forEach((el) => {
    if (el.querySelector(':scope > svg.i')) return;
    const s = H[el.dataset.ic as IconName];
    if (s) el.insertAdjacentHTML('afterbegin', s);
  });
}

/** Inside a section's <summary> (or a section button): icon, title, and a count or a tick on the right. */
export function sectionHead(icon: string, title: string, badge: string | number | boolean = ''): string {
  const b =
    badge === true || badge === '✓'
      ? `<span class="badge ok" title="✓">${H.check}</span>`
      : badge
        ? `<span class="badge">${badge}</span>`
        : '';
  return `<span class="sh-ic">${icon}</span><span class="sh-t">${title}</span>${b}`;
}
