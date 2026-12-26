import React, { useEffect } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useApp } from '../context/AppContext';

export const SplashScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { catalog } = useApp();

  useEffect(() => {
    const timer = setTimeout(() => {
      navigation.replace('TenantSelect');
    }, 1500);
    return () => clearTimeout(timer);
  }, [navigation]);

  return (
    <TouchableOpacity
      activeOpacity={0.95}
      onPress={() => navigation.replace('TenantSelect')}
      style={[styles.container, { backgroundColor: catalog.theme.navy }]}
    >
      <Text style={styles.kicker}>NEMBUS ECOSYSTEM</Text>
      <View style={styles.center}>
        <View style={[styles.logoBox, { backgroundColor: catalog.theme.primary }]}>
          <Text style={styles.logoText}>NL</Text>
        </View>
        <Text style={styles.title}>Nembus Lite</Text>
        <Text style={styles.subtitle}>Simple POS, Stock &amp; Credit for Small Shops</Text>
      </View>
      <Text style={styles.footer}>Online SME Edition • Tap to continue</Text>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 64,
    paddingHorizontal: 28,
  },
  kicker: {
    color: 'rgba(255,255,255,0.55)',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 2,
  },
  center: { alignItems: 'center' },
  logoBox: {
    width: 96,
    height: 96,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  logoText: { color: '#FFFFFF', fontSize: 38, fontWeight: '800' },
  title: { color: '#FFFFFF', fontSize: 32, fontWeight: '800' },
  subtitle: {
    color: '#99F6E4',
    fontSize: 15,
    marginTop: 8,
    textAlign: 'center',
  },
  footer: { color: 'rgba(255,255,255,0.65)', fontSize: 13 },
});
