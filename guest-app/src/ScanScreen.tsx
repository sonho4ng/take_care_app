import { useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { SafeAreaView } from 'react-native-safe-area-context';
import { t } from './appText';

interface Props {
  onScanned: (data: string) => void;
  onCancel: () => void;
}

export function ScanScreen({ onScanned, onCancel }: Props) {
  const [permission, requestPermission] = useCameraPermissions();
  const done = useRef(false);

  if (!permission) return <View style={styles.dark} />;

  if (!permission.granted) {
    return (
      <SafeAreaView style={[styles.dark, styles.center]}>
        <Text style={styles.text}>{t('Camera access is needed to scan the QR code of your stay.')}</Text>
        <Pressable style={styles.button} onPress={requestPermission}>
          <Text style={styles.buttonText}>{t('Allow camera')}</Text>
        </Pressable>
        <Pressable onPress={onCancel}>
          <Text style={styles.link}>{t('Cancel')}</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.dark}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={({ data }) => {
          if (done.current) return;
          done.current = true;
          onScanned(data);
        }}
      />
      <SafeAreaView style={styles.overlay} pointerEvents="box-none">
        <Text style={styles.hint}>{t('Point the camera at the QR code from your host')}</Text>
        <View style={styles.frame} />
        <Pressable style={styles.button} onPress={onCancel}>
          <Text style={styles.buttonText}>{t('Cancel')}</Text>
        </Pressable>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  dark: { flex: 1, backgroundColor: '#000' },
  center: { justifyContent: 'center', alignItems: 'center', padding: 24, gap: 16 },
  text: { color: '#fff', fontSize: 16, textAlign: 'center' },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'space-between', paddingVertical: 32 },
  hint: { color: '#fff', fontSize: 16, backgroundColor: 'rgba(0,0,0,.5)', padding: 10, borderRadius: 10 },
  frame: { width: 240, height: 240, borderWidth: 3, borderColor: '#fff', borderRadius: 24 },
  button: { backgroundColor: 'rgba(255,255,255,.2)', paddingVertical: 14, paddingHorizontal: 28, borderRadius: 14 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  link: { color: '#9bb2ff', fontSize: 15 },
});
