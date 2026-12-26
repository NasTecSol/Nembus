import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
  SafeAreaView,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { OwnerPinModal } from '../components/OwnerPinModal';

export const LoginScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { selectedTenant, login, catalog } = useApp();
  const [userLogin, setUserLogin] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);

  const slug = selectedTenant?.slug || 'alnoor-mart';

  const handleSignIn = async () => {
    if (!userLogin.trim() || !password) {
      Alert.alert('Missing Fields', 'Please enter your email/username and password.');
      return;
    }
    setLoading(true);
    try {
      await login(slug, userLogin.trim(), password);
      navigation.replace('MainTabs');
    } catch (err: any) {
      Alert.alert('Sign In Failed', err.message || 'Please check credentials and backend.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: catalog.theme.canvas }]}>
      <View style={styles.container}>
        <View style={styles.topRow}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={20} color={catalog.theme.primary} />
            <Text style={[styles.backText, { color: catalog.theme.primary }]}>Change Shop</Text>
          </TouchableOpacity>
          <View style={styles.tenantBadge}>
            <Text style={styles.tenantBadgeText}>{selectedTenant?.tenant_name || slug}</Text>
          </View>
        </View>

        <Text style={styles.title}>Welcome Back</Text>
        <Text style={styles.subtitle}>Sign in to load your live shop catalog and start your day.</Text>

        <View style={styles.card}>
          <Text style={styles.label}>Email or Username</Text>
          <TextInput
            value={userLogin}
            onChangeText={setUserLogin}
            placeholder="owner@shop.com"
            autoCapitalize="none"
            style={styles.input}
          />
          <Text style={[styles.label, { marginTop: 14 }]}>Password</Text>
          <TextInput
            value={password}
            onChangeText={setPassword}
            placeholder="••••••••"
            secureTextEntry
            style={styles.input}
          />
        </View>

        <TouchableOpacity
          onPress={handleSignIn}
          disabled={loading}
          style={[styles.primaryBtn, { backgroundColor: catalog.theme.primary }]}
        >
          {loading ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.primaryBtnText}>Sign In</Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => setPinOpen(true)}
          style={styles.secondaryBtn}
        >
          <Ionicons name="keypad-outline" size={18} color="#0F172B" />
          <Text style={styles.secondaryBtnText}>Quick 4-Digit Staff PIN</Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => navigation.replace('MainTabs')}
          style={styles.previewLink}
        >
          <Text style={styles.previewLinkText}>Preview Screens Without Backend Login &rarr;</Text>
        </TouchableOpacity>
      </View>

      <OwnerPinModal
        visible={pinOpen}
        reason="Enter your 4-digit staff PIN to sign in"
        onClose={() => setPinOpen(false)}
        onAuthorized={() => {
          setPinOpen(false);
          navigation.replace('MainTabs');
        }}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: { flex: 1, padding: 20 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  backText: { fontSize: 14, fontWeight: '700' },
  tenantBadge: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E8F0', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 99 },
  tenantBadgeText: { fontSize: 12, fontWeight: '700', color: '#0F172B' },
  title: { fontSize: 28, fontWeight: '800', color: '#0F172B' },
  subtitle: { fontSize: 14, color: '#64748B', marginTop: 4, marginBottom: 24 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 20, padding: 18, borderWidth: 1, borderColor: '#E2E8F0', marginBottom: 18 },
  label: { fontSize: 13, fontWeight: '600', color: '#475569', marginBottom: 6 },
  input: { backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#CBD5E1', borderRadius: 12, paddingHorizontal: 14, height: 50, fontSize: 15 },
  primaryBtn: { height: 54, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  primaryBtnText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  secondaryBtn: { height: 50, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#CBD5E1', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  secondaryBtnText: { color: '#0F172B', fontSize: 14, fontWeight: '700' },
  previewLink: { marginTop: 22, alignItems: 'center' },
  previewLinkText: { color: '#64748B', fontSize: 13, fontWeight: '600' },
});
