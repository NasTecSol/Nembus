import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  StyleSheet,
  SafeAreaView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { apiRequest } from '../api/client';
import { useApp } from '../context/AppContext';
import { Tenant } from '../types';

export const TenantSelectScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { apiBaseUrl, setApiBaseUrl, selectedTenant, setSelectedTenant, catalog } = useApp();
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [search, setSearch] = useState('');
  const [manualSlug, setManualSlug] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showServerInput, setShowServerInput] = useState(false);

  const loadTenants = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<any>('/api/tenants/active', { baseUrl: apiBaseUrl });
      const list: Tenant[] = Array.isArray(res) ? res : res?.data || res?.tenants || [];
      setTenants(list);
      if (list.length > 0 && !selectedTenant) {
        setSelectedTenant(list[0]);
      }
    } catch (err: any) {
      setError(`Could not reach ${apiBaseUrl} (${err.message})`);
    } finally {
      setLoading(false);
    }
  }, [apiBaseUrl, selectedTenant, setSelectedTenant]);

  useEffect(() => {
    loadTenants();
  }, [loadTenants]);

  const filtered = tenants.filter(
    (t) =>
      (t.tenant_name || '').toLowerCase().includes(search.toLowerCase()) ||
      (t.slug || '').toLowerCase().includes(search.toLowerCase())
  );

  const handleContinue = () => {
    if (manualSlug.trim()) {
      setSelectedTenant({ tenant_name: manualSlug.trim(), slug: manualSlug.trim() });
    } else if (!selectedTenant) {
      setSelectedTenant({ tenant_name: 'Al-Noor Mini Mart', slug: 'alnoor-mart' });
    }
    navigation.navigate('Login');
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: catalog.theme.canvas }]}>
      <View style={styles.container}>
        <View style={styles.topRow}>
          <View style={styles.stepPill}>
            <Text style={[styles.stepText, { color: catalog.theme.primary }]}>Step 1 of 2</Text>
          </View>
          <TouchableOpacity onPress={() => setShowServerInput((s) => !s)}>
            <Text style={styles.serverLink}>
              {showServerInput ? 'Hide Server URL' : 'Dev Server URL'}
            </Text>
          </TouchableOpacity>
        </View>

        {showServerInput ? (
          <View style={styles.serverBox}>
            <Text style={styles.label}>Backend API URL</Text>
            <View style={styles.serverRow}>
              <TextInput
                value={apiBaseUrl}
                onChangeText={setApiBaseUrl}
                placeholder="http://localhost:8080"
                autoCapitalize="none"
                style={styles.serverInput}
              />
              <TouchableOpacity
                onPress={loadTenants}
                style={[styles.reloadBtn, { backgroundColor: catalog.theme.navy }]}
              >
                <Text style={styles.reloadText}>Connect</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}

        <Text style={styles.title}>Select Your Shop</Text>
        <Text style={styles.subtitle}>
          Choose your active tenant from the Nembus backend or enter a shop code.
        </Text>

        <View style={styles.searchWrap}>
          <Ionicons name="search" size={18} color="#94A3B8" />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search business name or slug..."
            style={styles.searchInput}
          />
        </View>

        {loading ? (
          <ActivityIndicator size="large" color={catalog.theme.primary} style={{ marginVertical: 24 }} />
        ) : error ? (
          <View style={styles.errorCard}>
            <Text style={styles.errorText}>{error}</Text>
            <Text style={styles.errorHint}>
              Enter a tenant slug below to continue or tap "Dev Server URL" to update the host.
            </Text>
          </View>
        ) : null}

        <FlatList
          data={filtered}
          keyExtractor={(item) => item.slug}
          contentContainerStyle={{ gap: 10, paddingBottom: 12 }}
          renderItem={({ item }) => {
            const active = selectedTenant?.slug === item.slug && !manualSlug.trim();
            return (
              <TouchableOpacity
                onPress={() => {
                  setManualSlug('');
                  setSelectedTenant(item);
                }}
                style={[
                  styles.tenantCard,
                  active && { borderColor: catalog.theme.primary, borderWidth: 2 },
                ]}
              >
                <View>
                  <Text style={styles.tenantName}>{item.tenant_name || item.slug}</Text>
                  <Text style={styles.tenantSlug}>{item.slug}</Text>
                </View>
                <Ionicons
                  name={active ? 'checkmark-circle' : 'ellipse-outline'}
                  size={24}
                  color={active ? catalog.theme.primary : '#CBD5E1'}
                />
              </TouchableOpacity>
            );
          }}
        />

        <View style={styles.manualBox}>
          <Text style={styles.label}>Or enter tenant slug directly</Text>
          <TextInput
            value={manualSlug}
            onChangeText={setManualSlug}
            placeholder="e.g., alnoor-mart"
            autoCapitalize="none"
            style={styles.manualInput}
          />
        </View>

        <TouchableOpacity
          onPress={handleContinue}
          style={[styles.primaryBtn, { backgroundColor: catalog.theme.navy }]}
        >
          <Text style={styles.primaryBtnText}>Continue to Sign In</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: { flex: 1, padding: 20 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  stepPill: { backgroundColor: '#CCFBF1', paddingHorizontal: 12, paddingVertical: 5, borderRadius: 99 },
  stepText: { fontSize: 12, fontWeight: '700' },
  serverLink: { fontSize: 12, fontWeight: '700', color: '#475569' },
  serverBox: { backgroundColor: '#FFFFFF', padding: 12, borderRadius: 14, borderWidth: 1, borderColor: '#E2E8F0', marginBottom: 12 },
  serverRow: { flexDirection: 'row', gap: 8, marginTop: 6 },
  serverInput: { flex: 1, backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#CBD5E1', borderRadius: 10, paddingHorizontal: 10, height: 42, fontSize: 13 },
  reloadBtn: { paddingHorizontal: 14, borderRadius: 10, justifyContent: 'center' },
  reloadText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  title: { fontSize: 26, fontWeight: '800', color: '#0F172B' },
  subtitle: { fontSize: 14, color: '#64748B', marginTop: 4, marginBottom: 16 },
  searchWrap: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFFFFF', borderRadius: 14, borderWidth: 1, borderColor: '#E2E8F0', paddingHorizontal: 14, height: 48, marginBottom: 14 },
  searchInput: { flex: 1, marginLeft: 8, fontSize: 15 },
  errorCard: { backgroundColor: '#FEF2F2', borderColor: '#FECACA', borderWidth: 1, borderRadius: 14, padding: 12, marginBottom: 12 },
  errorText: { color: '#B91C1C', fontSize: 13, fontWeight: '700' },
  errorHint: { color: '#7F1D1D', fontSize: 12, marginTop: 4 },
  tenantCard: { backgroundColor: '#FFFFFF', borderRadius: 16, padding: 16, borderWidth: 1, borderColor: '#E2E8F0', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  tenantName: { fontSize: 16, fontWeight: '700', color: '#0F172B' },
  tenantSlug: { fontSize: 13, color: '#64748B', marginTop: 2 },
  manualBox: { marginTop: 8, marginBottom: 14 },
  label: { fontSize: 12, fontWeight: '600', color: '#64748B' },
  manualInput: { marginTop: 6, backgroundColor: '#FFFFFF', borderRadius: 12, borderWidth: 1, borderColor: '#CBD5E1', paddingHorizontal: 14, height: 48, fontSize: 15 },
  primaryBtn: { height: 54, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  primaryBtnText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
});
