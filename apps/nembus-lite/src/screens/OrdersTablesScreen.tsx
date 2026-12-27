import React, { useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  SafeAreaView,
} from 'react-native';
import { useApp } from '../context/AppContext';

export const OrdersTablesScreen: React.FC = () => {
  const { catalog, tables, setTables, kdsOrders, setKdsOrders, showSnackbar, workOrders } = useApp();
  const [sub, setSub] = useState<'floor' | 'kds' | 'menu' | 'spoilage' | 'online'>('floor');
  const [menuItems, setMenuItems] = useState([
    { id: 1, name: 'Chicken Shawarma', price: 24, available: true },
    { id: 2, name: 'Beef Burger Meal', price: 42, available: true },
    { id: 3, name: 'Iced Spanish Latte', price: 22, available: false },
  ]);

  const menuTitle = catalog.labelOverrides?.restaurant_catalog || 'Menu';

  const onlineQueue = workOrders.filter((wo) => {
    const meta = (wo.metadata || {}) as Record<string, any>;
    const origin = String(meta.origin_channel || meta.origin || '').toLowerCase();
    const isStorefront = origin === 'storefront' || origin === 'online' || (!!wo.sales_order_id && origin !== 'pos');
    const status = String(wo.status || '').toLowerCase();
    const stage = String(wo.stage_code || '').toLowerCase();
    const ready = ['ready', 'ready_for_pickup', 'packed', 'completed'].includes(status) || ['ready', 'ready_for_pickup', 'packed', 'dispatch'].includes(stage);
    return isStorefront && ready;
  });

  const tapTable = (id: number) => {
    setTables((prev) =>
      prev.map((t) => {
        if (t.id !== id) return t;
        if (t.status === 'free') {
          showSnackbar(`Opened ${t.name}`);
          return { ...t, status: 'occupied', total: 45, minutes: 1 };
        }
        showSnackbar(`Settled & cleared ${t.name}`);
        return { ...t, status: 'free', total: 0, minutes: 0 };
      })
    );
  };

  const advanceKds = (id: string) => {
    const target = kdsOrders.find((o) => o.id === id);
    if (!target) return;
    if (target.status === 'cooking') {
      setKdsOrders((prev) => prev.map((o) => (o.id === id ? { ...o, status: 'ready' } : o)));
    } else {
      setKdsOrders((prev) => prev.filter((o) => o.id !== id));
      showSnackbar(`Served #${id}`, () => setKdsOrders((curr) => [...curr, target]));
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: catalog.theme.canvas }]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.title}>Orders &amp; Tables</Text>

        <View style={styles.tabsRow}>
          {(
            [
              ['floor', 'Tables'],
              ['kds', 'Kitchen (KDS)'],
              ['menu', menuTitle],
              ['spoilage', 'Spoilage'],
              ['online', 'Online'],
            ] as const
          ).map(([k, label]) => (
            <TouchableOpacity
              key={k}
              onPress={() => setSub(k)}
              style={[
                styles.segBtn,
                sub === k && { backgroundColor: catalog.theme.navy },
              ]}
            >
              <Text style={[styles.segTxt, sub === k && { color: '#FFFFFF' }]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {sub === 'floor' ? (
          <View style={styles.floorGrid}>
            {tables.map((t) => {
              const borderColor =
                t.status === 'free'
                  ? catalog.theme.success
                  : t.status === 'occupied'
                  ? catalog.theme.warning
                  : catalog.theme.billPrinted;
              const bg =
                t.status === 'free' ? '#ECFDF5' : t.status === 'occupied' ? '#FFFBEB' : '#F5F3FF';
              return (
                <TouchableOpacity
                  key={t.id}
                  onPress={() => tapTable(t.id)}
                  style={[styles.tableTile, { backgroundColor: bg, borderColor }]}
                >
                  <View style={styles.tableTop}>
                    <Text style={styles.tableName}>{t.name}</Text>
                    <Text style={styles.seats}>{t.seats} seats</Text>
                  </View>
                  <Text style={styles.tableStatus}>
                    {t.status === 'free'
                      ? 'Free • Tap to Open'
                      : `${catalog.currency} ${t.total} • ${t.minutes}m`}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ) : null}

        {sub === 'kds' ? (
          <View style={{ gap: 12 }}>
            {kdsOrders.map((o) => {
              const barColor =
                o.status === 'ready'
                  ? catalog.theme.primary
                  : o.minutes >= 15
                  ? catalog.theme.danger
                  : catalog.theme.success;
              return (
                <View key={o.id} style={styles.kdsCard}>
                  <View style={[styles.kdsBar, { backgroundColor: barColor }]}>
                    <Text style={styles.kdsBarTxt}>
                      {o.table} • #{o.id}
                    </Text>
                    <Text style={styles.kdsBarTxt}>{o.minutes}m</Text>
                  </View>
                  <View style={styles.kdsBody}>
                    {o.items.map((it, idx) => (
                      <Text key={idx} style={styles.kdsItem}>
                        {it}
                      </Text>
                    ))}
                    <TouchableOpacity
                      onPress={() => advanceKds(o.id)}
                      style={[
                        styles.kdsBtn,
                        {
                          backgroundColor:
                            o.status === 'ready' ? catalog.theme.navy : catalog.theme.success,
                        },
                      ]}
                    >
                      <Text style={styles.kdsBtnTxt}>
                        {o.status === 'ready' ? 'Mark Served' : 'Mark Ready'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })}
          </View>
        ) : null}

        {sub === 'menu' ? (
          <View style={{ gap: 10 }}>
            {menuItems.map((m) => (
              <View key={m.id} style={styles.menuRow}>
                <View>
                  <Text style={styles.menuName}>{m.name}</Text>
                  <Text style={styles.menuPrice}>
                    {catalog.currency} {m.price}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() =>
                    setMenuItems((prev) =>
                      prev.map((x) => (x.id === m.id ? { ...x, available: !x.available } : x))
                    )
                  }
                  style={[
                    styles.availPill,
                    { backgroundColor: m.available ? '#ECFDF5' : '#FEF2F2' },
                  ]}
                >
                  <Text
                    style={{
                      fontWeight: '700',
                      fontSize: 12,
                      color: m.available ? '#047857' : '#B91C1C',
                    }}
                  >
                    {m.available ? 'Available' : 'Sold Out'}
                  </Text>
                </TouchableOpacity>
              </View>
            ))}
          </View>
        ) : null}

        {sub === 'online' ? (
          <View style={{ gap: 10 }}>
            <View style={styles.spoilCard}>
              <Text style={styles.menuName}>Online Storefront Ready-to-Ship</Text>
              <Text style={styles.menuPrice}>Storefront-origin orders that are ready/packed for pickup or dispatch.</Text>
            </View>
            {onlineQueue.length === 0 ? (
              <View style={styles.spoilCard}>
                <Text style={styles.menuName}>No ready storefront orders</Text>
                <Text style={styles.menuPrice}>Ready online orders will appear here for fulfillment.</Text>
              </View>
            ) : (
              onlineQueue.map((wo) => (
                <View key={wo.id} style={styles.menuRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.menuName}>{wo.wo_number || `WO-${wo.id}`} • {wo.product_name || `Product #${wo.product_id || ''}`}</Text>
                    <Text style={styles.menuPrice}>
                      {(wo.customer_name || 'Customer')} {wo.sales_order_number ? `• ${wo.sales_order_number}` : ''} • {wo.status}
                    </Text>
                  </View>
                  <View style={[styles.availPill, { backgroundColor: '#DBEAFE' }]}>
                    <Text style={{ fontWeight: '700', fontSize: 12, color: '#1D4ED8' }}>Storefront</Text>
                  </View>
                </View>
              ))
            )}
          </View>
        ) : null}

        {sub === 'spoilage' ? (
          <View style={styles.spoilCard}>
            <Text style={styles.menuName}>Log Spoilage / Broken Items</Text>
            <Text style={styles.menuPrice}>
              Record damaged, expired, or burnt kitchen items directly to Waste Logs.
            </Text>
            <TouchableOpacity
              onPress={() => showSnackbar('Spoilage logged & stock updated')}
              style={[styles.kdsBtn, { backgroundColor: catalog.theme.navy, marginTop: 14 }]}
            >
              <Text style={styles.kdsBtnTxt}>Save Spoilage Log</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: 16, paddingBottom: 110, gap: 14 },
  title: { fontSize: 22, fontWeight: '800', color: '#0F172B' },
  tabsRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  segBtn: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E8F0' },
  segTxt: { fontSize: 13, fontWeight: '700', color: '#475569' },
  floorGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tableTile: { width: '48%', minHeight: 110, borderRadius: 18, borderWidth: 2, padding: 14, justifyContent: 'space-between' },
  tableTop: { flexDirection: 'row', justifyContent: 'space-between' },
  tableName: { fontSize: 15, fontWeight: '800', color: '#0F172B' },
  seats: { fontSize: 12, color: '#475569', fontWeight: '600' },
  tableStatus: { fontSize: 13, fontWeight: '700', color: '#0F172B' },
  kdsCard: { backgroundColor: '#FFFFFF', borderRadius: 18, overflow: 'hidden', borderWidth: 1, borderColor: '#E2E8F0' },
  kdsBar: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 10 },
  kdsBarTxt: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  kdsBody: { padding: 14, gap: 6 },
  kdsItem: { fontSize: 15, fontWeight: '600', color: '#0F172B' },
  kdsBtn: { height: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginTop: 10 },
  kdsBtnTxt: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  menuRow: { backgroundColor: '#FFFFFF', borderRadius: 16, padding: 16, borderWidth: 1, borderColor: '#E2E8F0', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  menuName: { fontSize: 15, fontWeight: '700', color: '#0F172B' },
  menuPrice: { fontSize: 13, color: '#64748B', marginTop: 2 },
  availPill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 99 },
  spoilCard: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 18, borderWidth: 1, borderColor: '#E2E8F0' },
});
