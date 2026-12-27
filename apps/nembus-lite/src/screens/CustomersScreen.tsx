import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Modal,
  TextInput,
  StyleSheet,
  SafeAreaView,
  TouchableWithoutFeedback,
} from 'react-native';
import { useApp } from '../context/AppContext';
import { useNavigation } from '@react-navigation/native';

export const CustomersScreen: React.FC = () => {
  const { catalog, customers, setCustomers, addCustomer, showSnackbar, apiBaseUrl, token, selectedTenant } = useApp();
  const navigation = useNavigation();
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');

  const [filterHasBalance, setFilterHasBalance] = useState<boolean | undefined>();
  const [filterOriginChannel, setFilterOriginChannel] = useState<string | undefined>();
  const [selectedFilter, setSelectedFilter] = useState<'all' | 'has_balance' | 'no_balance'>('all');

  // Server-side pagination state
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(30);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const totalDue =
    customers?.length > 0
      ? customers.reduce((s, c) => s + c.balance, 0)
      : 0;
  const title =
    catalog.labelOverrides?.customers || 'Customers (Who Owes Me)';

  const recordPayment = (id: string | number) => {
    setCustomers((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const paid = Math.min(c.balance, 400);
        const nextBal = c.balance - paid;
        showSnackbar(`Recorded ${catalog.currency} ${paid} from ${c.name}`);
        return {
          ...c,
          balance: nextBal,
          status: nextBal <= 0 ? 'paid' : c.status,
          note: nextBal <= 0 ? 'All Paid' : c.note,
        };
      })
    );
  };

  const handleSaveCustomer = async () => {
    if (!name.trim()) return;
    await addCustomer(name, phone);
    setName('');
    setPhone('');
    setAddOpen(false);
  };

  useEffect(() => {
    // Load customers from backend with pagination and filters
    const loadCustomers = async () => {
      if (!token || !selectedTenant?.slug) return;
      setLoading(true);
      setError(null);
      try {
        const url = new URL(`${apiBaseUrl}/api/customers`);
        url.searchParams.set('page', String(page));
        url.searchParams.set('limit', String(limit));
        if (filterHasBalance !== undefined) {
          url.searchParams.set('has_balance', String(filterHasBalance));
        }
        if (filterOriginChannel && filterOriginChannel !== 'all') {
          url.searchParams.set('origin_channel', filterOriginChannel);
        }
        const res = await fetch(url.toString(), {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            token: token,
          },
        });
        const data = await res.json();
        const list: any[] = Array.isArray(data)
          ? data
          : Array.isArray(data?.data)
            ? data.data
            : Array.isArray(data?.customers)
              ? data.customers
              : [];
        if (res.ok && Array.isArray(list)) {
          setCustomers(list);
        } else if (!res.ok) {
          setError(data?.error || data?.message || 'Failed to load customers');
        }
      } catch (err: any) {
        setError(err?.message || 'Failed to load customers');
        showSnackbar('Error loading customers');
      } finally {
        setLoading(false);
      }
    };
    loadCustomers();
  }, [token, selectedTenant?.slug, page, limit, filterHasBalance, filterOriginChannel]);

  const applyBalanceFilter = (value: boolean | undefined) => {
    setFilterHasBalance(value);
    setPage(1); // reset to first page on filter change
    setSelectedFilter(value ? 'has_balance' : value === false ? 'no_balance' : 'all');
  };

  const applyOriginChannelFilter = (channel: string | undefined) => {
    setFilterOriginChannel(channel);
    setPage(1); // reset to first page on filter change
  };

  const renderFilterChips = () => (
    <View style={styles.filterContainer}>
      <TouchableOpacity
        onPress={() => applyBalanceFilter(true)}
        style={styles.chip}
      >
        <Text style={styles.chipText}>Has Balance</Text>
      </TouchableOpacity>
      <TouchableOpacity
        onPress={() => applyBalanceFilter(false)}
        style={styles.chip}
      >
        <Text style={styles.chipText}>No Balance</Text>
      </TouchableOpacity>
      <TouchableOpacity
        onPress={() => applyBalanceFilter(undefined)}
        style={styles.chip}
      >
        <Text style={styles.chipText}>All</Text>
      </TouchableOpacity>
      <TouchableOpacity
        onPress={() => applyOriginChannelFilter('general')}
        style={styles.chip}
      >
        <Text style={styles.chipText}>General</Text>
      </TouchableOpacity>
      <TouchableOpacity
        onPress={() => applyOriginChannelFilter('retail')}
        style={styles.chip}
      >
        <Text style={styles.chipText}>Retail</Text>
      </TouchableOpacity>
      <TouchableOpacity
        onPress={() => applyOriginChannelFilter('atelier')}
        style={styles.chip}
      >
        <Text style={styles.chipText}>Atelier</Text>
      </TouchableOpacity>
    </View>
  );

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: catalog.theme.canvas }]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.header}>
          <Text style={styles.title}>{title}</Text>
          <TouchableOpacity
            onPress={() => setAddOpen(true)}
            style={[styles.addBtn, { backgroundColor: catalog.theme.primary }]}
          >
            <Text style={styles.addBtnText}>+ Add</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.summaryBanner}>
          <Text style={styles.bannerLabel}>Total To Collect (Credit / Udhaar)</Text>
          <Text style={styles.bannerVal}>
            {catalog.currency} {totalDue.toLocaleString()}
          </Text>
        </View>

        {renderFilterChips()}

        <View style={styles.customerList}>
          {loading ? (
            <View style={styles.loadingState}>
              <Text>Loading customers...</Text>
            </View>
          ) : customers.length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.itemName}>No customers yet</Text>
              <Text style={styles.subText}>
                Add your first regular customer with just a name and phone number.
              </Text>
              <TouchableOpacity
                onPress={() => setAddOpen(true)}
                style={[styles.payBtn, { backgroundColor: catalog.theme.primary, marginTop: 8 }]}
              >
                <Text style={styles.payBtnTxt}>+ Add First Customer</Text>
              </TouchableOpacity>
            </View>
          ) : (
            customers.map((c) => (
              <View key={String(c.id)} style={styles.card}>
                <View style={styles.rowBetween}>
                  <View>
                    <Text style={styles.itemName}>{c.name}</Text>
                    <Text style={styles.subText}>{c.phone}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={styles.itemName}>
                      {catalog.currency} {c.balance.toLocaleString()}
                    </Text>
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '700',
                        color:
                          c.status === 'overdue'
                            ? catalog.theme.danger
                            : c.status === 'due'
                              ? catalog.theme.warning
                              : catalog.theme.success,
                      }}
                    >
                      {c.note}
                    </Text>
                  </View>
                </View>
                {c.balance > 0 ? (
                  <View style={styles.actionRow}>
                    <TouchableOpacity
                      onPress={() => showSnackbar(`WhatsApp reminder sent to ${c.name}`)}
                      style={[styles.waBtn, { borderColor: catalog.theme.whatsapp }]}
                    >
                      <Text style={[styles.waBtnTxt, { color: catalog.theme.whatsapp }]}>
                        WhatsApp Remind
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => recordPayment(c.id)}
                      style={[styles.payBtn, { backgroundColor: catalog.theme.primary }]}
                    >
                      <Text style={styles.payBtnTxt}>Record Payment</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}
              </View>
            ))
          )}
        </View>

        <Modal visible={addOpen} transparent animationType="slide" onRequestClose={() => setAddOpen(false)}>
          <View style={styles.backdrop}>
            <View style={styles.sheet}>
              <Text style={styles.sheetTitle}>Add Customer</Text>
              <Text style={styles.subText}>Name and phone number only — ready in seconds.</Text>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="Customer Name *"
                style={styles.input}
              />
              <TextInput
                value={phone}
                onChangeText={setPhone}
                placeholder="Phone Number (e.g., +966 5X XXX XXXX)"
                keyboardType="phone-pad"
                style={styles.input}
              />
              <TouchableOpacity
                onPress={handleSaveCustomer}
                style={[styles.primaryBtn, { backgroundColor: catalog.theme.primary }]}
              >
                <Text style={styles.primaryBtnTxt}>Save Customer</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setAddOpen(false)} style={styles.cancelBtn}>
                <Text style={styles.cancelTxt}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: 16, paddingBottom: 110, gap: 14 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 20, fontWeight: '800', color: '#0F172B', flex: 1, marginRight: 8 },
  addBtn: { paddingHorizontal: 14, height: 42, borderRadius: 12, justifyContent: 'center' },
  addBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  summaryBanner: { borderRadius: 18, padding: 18 },
  bannerLabel: { color: 'rgba(255,255,255,0.72)', fontSize: 12, fontWeight: '600' },
  bannerVal: { color: '#FFFFFF', fontSize: 28, fontWeight: '800', marginTop: 4 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 16, borderWidth: 1, borderColor: '#E2E8F0', gap: 10 },
  customerList: { gap: 12 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  itemName: { fontSize: 15, fontWeight: '700', color: '#0F172B' },
  subText: { fontSize: 13, color: '#64748B', marginTop: 2 },
  actionRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  waBtn: { flex: 1, height: 44, borderRadius: 12, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  waBtnTxt: { fontSize: 13, fontWeight: '700' },
  payBtn: { flex: 1, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  payBtnTxt: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,43,0.55)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 24 },
  sheetTitle: { fontSize: 20, fontWeight: '800', color: '#0F172B' },
  input: { height: 48, borderRadius: 12, borderWidth: 1, borderColor: '#CBD5E1', paddingHorizontal: 14, fontSize: 15, marginTop: 12 },
  primaryBtn: { height: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  primaryBtnTxt: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  cancelBtn: { alignItems: 'center', paddingTop: 12 },
  cancelTxt: { fontSize: 14, fontWeight: '600', color: '#64748B' },
  filterContainer: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#9CA3AF',
    backgroundColor: 'white',
    marginRight: 4,
  },
  chipText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#4B556B',
  },
  chipSelected: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#10B981',
    backgroundColor: '#ECFDF5',
    marginRight: 4,
  },
  chipSelectedText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#059669',
  },
  loadingState: {
    padding: 20,
    textAlign: 'center',
  },
});