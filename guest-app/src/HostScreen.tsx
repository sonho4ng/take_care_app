import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView, type WebViewNavigation } from 'react-native-webview';
import { SafeAreaView } from 'react-native-safe-area-context';
import { HOST_WEB_URL } from './config';

interface Props {
  onClose: () => void;
}

/**
 * Host mode: the same host site as the web (sign-in, stays, photos, guest requests),
 * so everything stays in sync between web and app.
 */
export function HostScreen({ onClose }: Props) {
  const web = useRef<WebView<{}>>(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (canGoBack) web.current?.goBack();
      else onClose();
      return true;
    });
    return () => sub.remove();
  }, [canGoBack, onClose]);

  if (!HOST_WEB_URL) {
    return (
      <SafeAreaView style={[styles.fill, styles.center]}>
        <Text style={styles.msg}>Host mode is not set up yet (EXPO_PUBLIC_HOST_WEB_URL).</Text>
        <Pressable onPress={onClose}>
          <Text style={styles.link}>← Back</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.fill} edges={['top', 'bottom']}>
      <View style={styles.bar}>
        <Pressable onPress={onClose} hitSlop={10}>
          <Text style={styles.barText}>← Exit host mode</Text>
        </Pressable>
      </View>
      {failed ? (
        <View style={[styles.fill, styles.center]}>
          <Text style={styles.msg}>Could not open the host editor. Check your internet connection.</Text>
          <Pressable
            onPress={() => {
              setFailed(false);
              web.current?.reload();
            }}
          >
            <Text style={styles.link}>Try again</Text>
          </Pressable>
        </View>
      ) : (
        <WebView
          ref={web}
          source={{ uri: HOST_WEB_URL }}
          style={styles.fill}
          javaScriptEnabled
          domStorageEnabled
          sharedCookiesEnabled
          setSupportMultipleWindows={false}
          allowsBackForwardNavigationGestures
          startInLoadingState
          renderLoading={() => <ActivityIndicator style={StyleSheet.absoluteFill} />}
          onNavigationStateChange={(s: WebViewNavigation) => setCanGoBack(s.canGoBack)}
          // Links outside the host site (e.g. Connect Telegram → t.me) open in Telegram / the browser.
          onShouldStartLoadWithRequest={(r) => {
            if (r.url.startsWith(HOST_WEB_URL) || r.url.startsWith('about:') || r.url.startsWith('blob:') || r.url.startsWith('data:')) return true;
            if (/^https?:/i.test(r.url) && !r.isTopFrame) return true;
            void Linking.openURL(r.url).catch(() => {});
            return false;
          }}
          onError={() => setFailed(true)}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#f4f6fb' },
  center: { alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14 },
  bar: { paddingHorizontal: 14, paddingVertical: 8, backgroundColor: '#1d2433' },
  barText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  msg: { fontSize: 15, color: '#1d2433', textAlign: 'center' },
  link: { color: '#2f5bff', fontSize: 15 },
});
