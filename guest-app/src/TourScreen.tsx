import { useEffect, useRef } from 'react';
import { ActivityIndicator, BackHandler, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { HOST_WEB_URL } from './config';
import { DEMO_CODE } from './loadProperty';

interface Props {
  code: string;
  onClose: () => void;
}

/** Shows the hosted guest page (same viewer as the web link), so photos and data stay cached between visits. */
export function TourScreen({ code, onClose }: Props) {
  const web = useRef<WebView<{}>>(null);
  const canGoBack = useRef(false);
  const base = HOST_WEB_URL.endsWith('/') ? HOST_WEB_URL : HOST_WEB_URL + '/';
  const uri = `${base}guest.html?${code === DEMO_CODE ? 'demo' : 'code=' + encodeURIComponent(code)}&app=1`;

  // Android back button: go up inside the stay first, then back to the home screen.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (canGoBack.current) web.current?.goBack();
      else onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);

  return (
    <View style={styles.container}>
      <WebView
        ref={web}
        source={{ uri }}
        style={styles.container}
        javaScriptEnabled
        domStorageEnabled
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        allowsBackForwardNavigationGestures
        cacheEnabled
        startInLoadingState
        renderLoading={() => (
          <View style={styles.loading}>
            <ActivityIndicator size="large" />
          </View>
        )}
        onNavigationStateChange={(s) => (canGoBack.current = s.canGoBack)}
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
  container: { flex: 1, backgroundColor: '#fff' },
  loading: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
});
