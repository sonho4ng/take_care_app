import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { t } from './appText';

interface Props {
  loading: boolean;
  error: string | null;
  onOpen: (codeOrUrl: string) => void;
  onScan: () => void;
  onHost: () => void;
}

export function HomeScreen({ loading, error, onOpen, onScan, onHost }: Props) {
  const [code, setCode] = useState('');

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Text style={styles.logo}>🏠</Text>
        <Text style={styles.title}>Take Care</Text>
        <Text style={styles.subtitle}>{t('Find your way in and get answers about your stay.')}</Text>

        <Pressable style={[styles.button, styles.primary]} onPress={onScan} disabled={loading}>
          <Text style={styles.primaryText}>📷  {t('Scan the QR code')}</Text>
        </Pressable>

        <Text style={styles.or}>{t('or enter the code from your host')}</Text>
        <View style={styles.row}>
          <TextInput
            style={styles.input}
            value={code}
            onChangeText={setCode}
            placeholder={t('Stay code')}
            autoCapitalize="characters"
            autoCorrect={false}
            returnKeyType="go"
            onSubmitEditing={() => onOpen(code)}
            editable={!loading}
          />
          <Pressable style={[styles.button, styles.open]} onPress={() => onOpen(code)} disabled={loading}>
            <Text style={styles.primaryText}>{t('Open')}</Text>
          </Pressable>
        </View>

        {loading && <ActivityIndicator style={{ marginTop: 16 }} />}
        {error && <Text style={styles.error}>{error}</Text>}

        <Pressable onPress={() => onOpen('DEMO')} disabled={loading}>
          <Text style={styles.demo}>{t('Try the demo stay')}</Text>
        </Pressable>

        <Pressable style={styles.hostButton} onPress={onHost} disabled={loading}>
          <Text style={styles.hostText}>🔑  {t("I'm a host")}</Text>
        </Pressable>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f4f6fb' },
  container: { flex: 1, justifyContent: 'center', padding: 24 },
  logo: { fontSize: 56, textAlign: 'center' },
  title: { fontSize: 30, fontWeight: '700', textAlign: 'center', color: '#1d2433' },
  subtitle: { fontSize: 15, textAlign: 'center', color: '#5b6478', marginTop: 6, marginBottom: 32 },
  button: { borderRadius: 14, paddingVertical: 15, paddingHorizontal: 18, alignItems: 'center' },
  primary: { backgroundColor: '#2f5bff' },
  primaryText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  or: { textAlign: 'center', color: '#7a8397', marginVertical: 18 },
  row: { flexDirection: 'row', gap: 8 },
  input: {
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#cdd3e0',
    paddingHorizontal: 16,
    fontSize: 18,
    letterSpacing: 2,
    color: '#1d2433',
  },
  open: { backgroundColor: '#1d2433' },
  error: { color: '#c62828', textAlign: 'center', marginTop: 14 },
  demo: { color: '#2f5bff', textAlign: 'center', marginTop: 28, fontSize: 15 },
  hostButton: {
    marginTop: 36,
    alignSelf: 'center',
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#cdd3e0',
  },
  hostText: { color: '#1d2433', fontSize: 15 },
});
