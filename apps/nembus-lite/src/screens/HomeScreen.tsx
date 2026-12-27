import React, { useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Modal,
  TextInput,
  StyleSheet,
  SafeAreaView,
  RefreshControl,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';

export const HomeScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const {
    selectedTenant,
    catalog,
    shiftOpen,
    openingFloat,
    todaySales,
    cashInHand,
    customers,
    products,
    approvals,
    openShift,
    closeShift,
    isSyncing,
    syncBackendCatalogAndData,
  } = useApp();

  const [showFullDay, setShowFullDay] = useState(false);
  const [shiftModal, setShiftModal] = useState(false);
  const [floatInput, setFloatInput] = useState('500');
  const [countedInput, setCountedInput] = useState('');

  const toCollect = customers.reduce((sum, c) => sum + c.balance, 0);
  const lowStockCount = products.filter((p) => p.stock <= 3).length;
  const expectedCash = openingFloat + cashInHand;
  const countedNum = Number(countedInput || expectedCash);
  const variance = countedNum - expectedCash;

  const openShiftModal = () => {
    setFloatInput(String(openingFloat));
    setCountedInput(String(expectedCash));
    setShiftModal(true);
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: catalog.theme.canvas }]}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl refreshing={isSyncing} onRefresh={() => syncBackendCatalogAndData()} />
        }
      >
        {/* Header */}
        <View style={styles.header}>
          <View>
            <Text style={styles.shopName}>
              {selectedTenant?.tenant_name || 'Al-Noor Mini Mart'}
            </Text>
            <View style={styles.statusRow}>
              <View
                style={[
                  styles.statusDot,
                  { backgroundColor: shiftOpen ? catalog.theme.success : catalog.theme.warning },
                ]}
              />
              <Text
                style={[
                  styles.statusText,
                  { color: shiftOpen ? catalog.theme.success : catalog.theme.warning },
                ]}
              >
                {shiftOpen ? `Shift Open • Float ${catalog.currency} ${openingFloat}` : 'Day Not Started'}
              </Text>
            </View>
          </View>
          <TouchableOpacity
            onPress={() => navigation.navigate('More')}
            style={styles.bellBtn}
          >
            <Ionicons name="notifications-outline" size={22} color="#0F172B" />
            {approvals.length > 0 ? (
              <View style={[styles.badge, { backgroundColor: catalog.theme.danger }]}>
                <Text style={styles.badgeText}>{approvals.length}</Text>
              </View>
            ) : null}
            {catalog.featureFlags.storefront ? (
              <View style={styles.storefrontBadge}>
                <Text style={styles.badgeText}>S</Text>
              </View>
            ) : null}
          </TouchableOpacity>
        </View>

        {/* Hero Today's Sales Card */}
        <View style={[styles.heroCard, { backgroundColor: catalog.theme.navy }]}>
          <View style={styles.heroTop}>
            <Text style={styles.heroLabel}>Today's Sales</Text>
            <View style={styles.growthPill}>
              <Text style={[styles.growthText, { color: catalog.theme.accent }]}>
                {catalog.profileCode === 'sme_cafe' ? 'Cafe SME' : catalog.profileCode === 'sme_retail' ? 'Retail SME' : catalog.profileCode}
                {catalog.loadedFromBackend ? ' • Live' : ' • Preview'}
              </Text>
            </View>
          </View>
          <Text style={styles.heroAmount}>
            {catalog.currency} {todaySales.toLocaleString()}
          </Text>
          <TouchableOpacity onPress={() => setShowFullDay((v) => !v)}>
            <Text style={[styles.expandLink, { color: catalog.theme.accent }]}>
              {showFullDay ? 'Hide full day summary ▲' : 'View full day summary ▼'}
            </Text>
          </TouchableOpacity>

          {showFullDay ? (
            <View style={styles.fullDayRow}>
              <View>
                <Text style={styles.fullDayLabel}>Cash Sales</Text>
                <Text style={styles.fullDayValue}>
                  {catalog.currency} {cashInHand.toLocaleString()}
                </Text>
              </View>
              <View>
                <Text style={styles.fullDayLabel}>Card / Bank</Text>
                <Text style={styles.fullDayValue}>
                  {catalog.currency} {Math.max(0, todaySales - cashInHand).toLocaleString()}
                </Text>
              </View>
            </View>
          ) : null}
        </View>

        {/* 2-Column Actionable Cards */}
        <View style={styles.twoCol}>
          <View style={styles.metricCard}>
            <Text style={styles.metricLabel}>Cash in Hand</Text>
            <Text style={styles.metricVal}>
              {catalog.currency} {cashInHand.toLocaleString()}
            </Text>
            <Text style={[styles.metricSub, { color: catalog.theme.success }]}>● In Drawer</Text>
          </View>

          <TouchableOpacity
            onPress={() =>
              navigation.navigate(catalog.businessVertical === 'cafe' ? 'More' : 'Customers')
            }
            style={styles.metricCard}
          >
            <Text style={styles.metricLabel}>To Collect (Credit)</Text>
            <Text style={styles.metricVal}>
              {catalog.currency} {toCollect.toLocaleString()}
            </Text>
            <Text style={[styles.metricSub, { color: catalog.theme.warning }]}>
              Collect Money &rarr;
            </Text>
          </TouchableOpacity>
        </View>

        {/* My Shift Card */}
        <View style={styles.card}>
          <View style={styles.shiftRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.kicker}>MY SHIFT</Text>
              <Text style={styles.cardTitle}>
                {shiftOpen ? 'Register is Open' : 'Ready to Start Day'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={openShiftModal}
              style={[styles.shiftBtn, { backgroundColor: catalog.theme.primary }]}
            >
              <Text style={styles.shiftBtnText}>
                {shiftOpen ? 'End Day & Count' : 'Start Day'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Review Alerts */}
        <View style={styles.card}>
          <Text style={styles.kicker}>REVIEW ALERTS</Text>
          <TouchableOpacity
            onPress={() => navigation.navigate('Stock')}
            style={[styles.alertRow, styles.alertDivider]}
          >
            <View style={styles.alertLeft}>
              <View style={[styles.statusDot, { backgroundColor: catalog.theme.warning }]} />
              <Text style={styles.alertText}>{lowStockCount} Low Stock items</Text>
            </View>
            <Text style={[styles.alertAction, { color: catalog.theme.primary }]}>Restock &rarr;</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => navigation.navigate('More')}
            style={styles.alertRow}
          >
            <View style={styles.alertLeft}>
              <View style={[styles.statusDot, { backgroundColor: catalog.theme.danger }]} />
              <Text style={styles.alertText}>{approvals.length} Approvals Waiting</Text>
            </View>
            <Text style={[styles.alertAction, { color: catalog.theme.primary }]}>Review &rarr;</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* Start Day / End Day & Count Cash Sheet */}
      <Modal visible={shiftModal} transparent animationType="slide" onRequestClose={() => setShiftModal(false)}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>
              {shiftOpen ? 'End Day & Count Cash' : 'Start Day (Cash in Drawer)'}
            </Text>
            {!shiftOpen ? (
              <>
                <Text style={styles.sheetSub}>Enter starting cash float to open your shift.</Text>
                <TextInput
                  value={floatInput}
                  onChangeText={setFloatInput}
                  keyboardType="numeric"
                  style={styles.bigInput}
                />
                <TouchableOpacity
                  onPress={async () => {
                    await openShift(Number(floatInput || 0));
                    setShiftModal(false);
                  }}
                  style={[styles.sheetPrimary, { backgroundColor: catalog.theme.primary }]}
                >
                  <Text style={styles.sheetPrimaryText}>Start Day</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <Text style={styles.sheetSub}>
                  Expected Cash: {catalog.currency} {expectedCash.toFixed(2)}
                </Text>
                <TextInput
                  value={countedInput}
                  onChangeText={setCountedInput}
                  keyboardType="numeric"
                  style={styles.bigInput}
                />
                <View
                  style={[
                    styles.varianceBox,
                    {
                      backgroundColor:
                        Math.abs(variance) < 0.01 ? '#ECFDF5' : variance < 0 ? '#FFFBEB' : '#EFF6FF',
                    },
                  ]}
                >
                  <Text style={styles.varianceText}>
                    {Math.abs(variance) < 0.01
                      ? 'Exact Match (0.00)'
                      : variance < 0
                      ? `Short by ${catalog.currency} ${Math.abs(variance).toFixed(2)}`
                      : `Over by ${catalog.currency} ${variance.toFixed(2)}`}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={async () => {
                    await closeShift(countedNum);
                    setShiftModal(false);
                  }}
                  style={[styles.sheetPrimary, { backgroundColor: catalog.theme.primary }]}
                >
                  <Text style={styles.sheetPrimaryText}>Close Day &amp; Save Summary</Text>
                </TouchableOpacity>
              </>
            )}
            <TouchableOpacity onPress={() => setShiftModal(false)} style={styles.cancelBtn}>
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: 16, paddingBottom: 110, gap: 14 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  shopName: { fontSize: 20, fontWeight: '800', color: '#0F172B' },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { fontSize: 12, fontWeight: '700' },
  bellBtn: { width: 44, height: 44, borderRadius: 14, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E8F0', alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: -4, right: -4, width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  heroCard: { borderRadius: 20, padding: 18 },
  heroTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  heroLabel: { color: 'rgba(255,255,255,0.75)', fontSize: 13, fontWeight: '600' },
  growthPill: { backgroundColor: 'rgba(16,185,129,0.18)', paddingHorizontal: 10, paddingVertical: 3, borderRadius: 99 },
  growthText: { fontSize: 12, fontWeight: '700' },
  heroAmount: { color: '#FFFFFF', fontSize: 32, fontWeight: '800', marginTop: 6 },
  expandLink: { fontSize: 13, fontWeight: '700', marginTop: 10 },
  fullDayRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.12)' },
  fullDayLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 12 },
  fullDayValue: { color: '#FFFFFF', fontSize: 15, fontWeight: '700', marginTop: 2 },
  twoCol: { flexDirection: 'row', gap: 12 },
  metricCard: { flex: 1, backgroundColor: '#FFFFFF', borderRadius: 18, padding: 14, borderWidth: 1, borderColor: '#E2E8F0' },
  metricLabel: { fontSize: 12, color: '#64748B', fontWeight: '600' },
  metricVal: { fontSize: 20, fontWeight: '800', color: '#0F172B', marginTop: 4 },
  metricSub: { fontSize: 12, fontWeight: '700', marginTop: 6 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 16, borderWidth: 1, borderColor: '#E2E8F0' },
  kicker: { fontSize: 11, fontWeight: '800', color: '#94A3B8', letterSpacing: 0.8, marginBottom: 6 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: '#0F172B' },
  shiftRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  shiftBtn: { paddingHorizontal: 16, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  shiftBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  alertRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10 },
  alertDivider: { borderBottomWidth: 1, borderBottomColor: '#F1F5F9' },
  alertLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  alertText: { fontSize: 15, fontWeight: '600', color: '#0F172B' },
  alertAction: { fontSize: 13, fontWeight: '700' },
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,43,0.55)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 24 },
  sheetTitle: { fontSize: 20, fontWeight: '800', color: '#0F172B' },
  sheetSub: { fontSize: 13, color: '#64748B', marginTop: 4, marginBottom: 14 },
  bigInput: { height: 56, borderRadius: 14, borderWidth: 1, borderColor: '#CBD5E1', paddingHorizontal: 16, fontSize: 22, fontWeight: '800', marginBottom: 14 },
  varianceBox: { padding: 12, borderRadius: 12, alignItems: 'center', marginBottom: 14 },
  varianceText: { fontSize: 14, fontWeight: '700', color: '#0F172B' },
  sheetPrimary: { height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  sheetPrimaryText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  cancelBtn: { alignItems: 'center', paddingTop: 14 },
  cancelText: { fontSize: 14, fontWeight: '600', color: '#64748B' },
  storefrontBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#3B82F6',
    borderRadius: 999,
    paddingHorizontal: 4,
    paddingVertical: 2,
    marginLeft: 8,
  },
});
