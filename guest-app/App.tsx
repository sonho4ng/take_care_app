import { useCallback, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { findStay } from './src/loadProperty';
import { HomeScreen } from './src/HomeScreen';
import { ScanScreen } from './src/ScanScreen';
import { TourScreen } from './src/TourScreen';
import { HostScreen } from './src/HostScreen';

type Screen = { name: 'home' } | { name: 'scan' } | { name: 'host' } | { name: 'tour'; code: string };

export default function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'home' });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = useCallback(async (codeOrLink: string) => {
    setScreen({ name: 'home' });
    setError(null);
    setLoading(true);
    try {
      const code = await findStay(codeOrLink);
      setScreen({ name: 'tour', code });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  const goHome = useCallback(() => setScreen({ name: 'home' }), []);

  return (
    <SafeAreaProvider>
      <StatusBar style={screen.name === 'scan' ? 'light' : 'dark'} />
      {screen.name === 'home' && (
        <HomeScreen
          loading={loading}
          error={error}
          onOpen={open}
          onScan={() => setScreen({ name: 'scan' })}
          onHost={() => setScreen({ name: 'host' })}
        />
      )}
      {screen.name === 'scan' && <ScanScreen onScanned={open} onCancel={goHome} />}
      {screen.name === 'host' && <HostScreen onClose={goHome} />}
      {screen.name === 'tour' && <TourScreen code={screen.code} onClose={goHome} />}
    </SafeAreaProvider>
  );
}
