import { useEffect, useMemo } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import type { Property } from '../../shared/types';
import { buildViewerHtml } from '../../shared/viewerHtml';

interface Props {
  property: Property;
  onClose: () => void;
}

export function TourScreen({ property, onClose }: Props) {
  const html = useMemo(() => buildViewerHtml(property, { closeButton: true }), [property]);

  // Android back button returns to the home screen
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);

  return (
    <View style={styles.container}>
      <WebView
        source={{ html, baseUrl: 'https://takecare.local/' }}
        originWhitelist={['*']}
        style={styles.container}
        javaScriptEnabled
        domStorageEnabled
        bounces={false}
        overScrollMode="never"
        onMessage={(e) => {
          try {
            const msg = JSON.parse(e.nativeEvent.data);
            if (msg.type === 'close') onClose();
          } catch {
            // ignore
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#111' },
});
