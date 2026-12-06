// Start screens of the app, in the phone's language (the stay itself asks the guest once, inside the page).
import { guessLang, makeT, type Dict, type Lang } from '../../shared/i18n';
import { GUEST_TEXT } from '../../shared/guestText';

const KEYS = [
  'Find your way in and get answers about your stay.',
  'Scan the QR code',
  'or enter the code from your host',
  'Try the demo stay',
  "I'm a host",
  'Camera access is needed to scan the QR code of your stay.',
  'Allow camera',
  'Point the camera at the QR code from your host',
  'Enter your stay code.',
  'This QR code is not a Take Care stay.',
  'The app is not connected to a server yet.',
  'Server error ({n}). Please try again.',
  'No stay found for code "{code}". Check the code from your host.',
];

const T: Record<Exclude<Lang, 'en'>, string[]> = {
  vi: [
    'Tìm đường vào và giải đáp mọi thắc mắc về chỗ ở.',
    'Quét mã QR',
    'hoặc nhập mã chủ nhà gửi cho bạn',
    'Xem thử bản mẫu',
    'Tôi là chủ nhà',
    'Cần quyền dùng camera để quét mã QR của chỗ ở.',
    'Cho phép camera',
    'Đưa camera vào mã QR chủ nhà đưa cho bạn',
    'Hãy nhập mã chỗ ở.',
    'Mã QR này không phải của Take Care.',
    'App chưa được kết nối máy chủ.',
    'Lỗi máy chủ ({n}). Hãy thử lại.',
    'Không tìm thấy chỗ ở có mã "{code}". Hãy kiểm tra lại mã chủ nhà gửi.',
  ],
  zh: [
    '找到入住路线，解答关于住宿的所有问题。',
    '扫描二维码',
    '或输入房东给您的代码',
    '试用演示',
    '我是房东',
    '需要使用相机来扫描住宿的二维码。',
    '允许使用相机',
    '将相机对准房东给您的二维码',
    '请输入住宿代码。',
    '这不是 Take Care 的二维码。',
    '应用尚未连接服务器。',
    '服务器错误（{n}）。请重试。',
    '找不到代码为“{code}”的住宿。请核对房东给您的代码。',
  ],
  ko: [
    '찾아오는 길과 숙소에 관한 모든 답을 확인하세요.',
    'QR 코드 스캔',
    '또는 호스트에게 받은 코드를 입력하세요',
    '데모 숙소 보기',
    '호스트입니다',
    '숙소 QR 코드를 스캔하려면 카메라 권한이 필요합니다.',
    '카메라 허용',
    '호스트에게 받은 QR 코드에 카메라를 맞추세요',
    '숙소 코드를 입력하세요.',
    'Take Care QR 코드가 아닙니다.',
    '앱이 아직 서버에 연결되지 않았습니다.',
    '서버 오류 ({n}). 다시 시도하세요.',
    '"{code}" 코드의 숙소를 찾을 수 없습니다. 호스트에게 받은 코드를 확인하세요.',
  ],
  ja: [
    '行き方と宿泊先についての答えがすぐに見つかります。',
    'QRコードをスキャン',
    'またはホストから届いたコードを入力',
    'デモを見る',
    'ホストの方はこちら',
    '宿泊先のQRコードを読み取るにはカメラへのアクセスが必要です。',
    'カメラを許可',
    'ホストから届いたQRコードにカメラを向けてください',
    '宿泊コードを入力してください。',
    'Take CareのQRコードではありません。',
    'アプリはまだサーバーに接続されていません。',
    'サーバーエラー（{n}）。もう一度お試しください。',
    'コード「{code}」の宿泊先が見つかりません。ホストから届いたコードをご確認ください。',
  ],
  fr: [
    'Trouvez l’accès et toutes les réponses sur votre logement.',
    'Scanner le QR code',
    'ou saisissez le code envoyé par votre hôte',
    'Essayer le logement de démo',
    'Je suis hôte',
    'L’accès à la caméra est nécessaire pour scanner le QR code du logement.',
    'Autoriser la caméra',
    'Visez le QR code donné par votre hôte',
    'Saisissez le code du logement.',
    'Ce QR code n’est pas un logement Take Care.',
    'L’application n’est pas encore reliée à un serveur.',
    'Erreur du serveur ({n}). Réessayez.',
    'Aucun logement trouvé pour le code « {code} ». Vérifiez le code envoyé par votre hôte.',
  ],
};

function phoneLocales(): string[] {
  try {
    return [Intl.DateTimeFormat().resolvedOptions().locale];
  } catch {
    return [];
  }
}

export const appLang: Lang = guessLang(phoneLocales());
const own: Dict = {};
if (appLang !== 'en') KEYS.forEach((k, i) => (own[k] = T[appLang][i]));
export const t = makeT({ ...(GUEST_TEXT[appLang] ?? {}), ...own });
