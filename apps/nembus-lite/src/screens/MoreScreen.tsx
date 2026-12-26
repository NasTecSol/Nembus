import React, { useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  SafeAreaView,
  Modal,
  TextInput,
} from 'react-native';
import { useApp } from '../context/AppContext';

export const MoreScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const {
    catalog,
    customers,
    setCustomers,
    approvals,
    decideApproval,
    setPreviewVertical,
    logout,
    syncBackendCatalogAndData,
    showSnackbar,
    stores,
    activeStoreId,
    switchStore,
    shiftOpen,
    openingFloat,
    cashInHand,
    todaySales,
    products,
    openShift,
    closeShift,
    workOrders,
  } = useApp();

  const [section, setSection] = useState<'hub' | 'customers' | 'reports' | 'approvals' | 'stores'>('hub');
  const [shiftModal, setShiftModal] = useState(false);
  const [floatInput, setFloatInput] = useState(String(openingFloat || 500));
  const [countedInput, setCountedInput] = useState(String((openingFloat || 0) + (cashInHand || 0)));
  const caps = catalog.roleCapabilities;
  const isManager = (caps?.role_mode || 'manager') === 'manager';
  const customersPromotedToTab =
    catalog.businessVertical === 'retail' && catalog.featureFlags.table_service !== true;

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

  if (section === 'customers') {
    const totalDue = customers.reduce((s, c) => s + c.balance, 0);
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: catalog.theme.canvas }]}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <TouchableOpacity onPress={() => setSection('hub')}>
            <Text style={[styles.backLink, { color: catalog.theme.primary }]}>&larr; Back to More</Text>
          </TouchableOpacity>
          <Text style={styles.title}>Customers (Who Owes Me)</Text>
          <View style={[styles.summaryBanner, { backgroundColor: catalog.theme.navy }]}>
            <Text style={styles.bannerLabel}>Total To Collect</Text>
            <Text style={styles.bannerVal}>
              {catalog.currency} {totalDue.toLocaleString()}
            </Text>
          </View>
          {customers.map((c) => (
            <View key={String(c.id)} style={styles.card}>
              <View style={styles.rowBetween}>
                <View>
                  <Text style={styles.itemName}>{c.name}</Text>
                  <Text style={styles.subText}>{c.phone}</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={styles.itemName}>
                    {catalog.currency} {c.balance}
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
          ))}
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (section === 'reports') {
    const bars = [48, 62, 54, 78, 95, 84, 70];
    const days = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: catalog.theme.canvas }]}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <TouchableOpacity onPress={() => setSection('hub')}>
            <Text style={[styles.backLink, { color: catalog.theme.primary }]}>&larr; Back to More</Text>
          </TouchableOpacity>
          <Text style={styles.title}>Money &amp; Reports</Text>
          <View style={styles.card}>
            <Text style={styles.subText}>This Week's Sales</Text>
            <Text style={styles.reportBig}>{catalog.currency} 48,920</Text>
            <View style={styles.chartRow}>
              {bars.map((h, i) => (
                <View key={i} style={styles.barCol}>
                  <View
                    style={[
                      styles.barFill,
                      {
                        height: `${h}%`,
                        backgroundColor: i === 4 ? catalog.theme.primary : '#99F6E4',
                      },
                    ]}
                  />
                  <Text style={styles.barDay}>{days[i]}</Text>
                </View>
              ))}
            </View>
          </View>
          <TouchableOpacity
            onPress={() => showSnackbar('Exported PDF/CSV summary for accountant')}
            style={[styles.payBtn, { backgroundColor: catalog.theme.primary, height: 50 }]}
          >
            <Text style={styles.payBtnTxt}>Export Summary (PDF / CSV)</Text>
          </TouchableOpacity>
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (section === 'approvals') {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: catalog.theme.canvas }]}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <TouchableOpacity onPress={() => setSection('hub')}>
            <Text style={[styles.backLink, { color: catalog.theme.primary }]}>&larr; Back to More</Text>
          </TouchableOpacity>
          <Text style={styles.title}>Approvals</Text>
          {approvals.length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.subText}>All caught up! No pending requests.</Text>
            </View>
          ) : (
            approvals.map((a) => (
              <View key={String(a.id)} style={styles.card}>
                <Text style={styles.itemName}>{a.title}</Text>
                <Text style={styles.subText}>
                  {a.requestedBy} • {a.reference}
                </Text>
                <View style={styles.actionRow}>
                  <TouchableOpacity
                    onPress={() => decideApproval(a.id, 'reject')}
                    style={styles.rejectBtn}
                  >
                    <Text style={styles.rejectTxt}>Reject</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => decideApproval(a.id, 'approve')}
                    style={[styles.payBtn, { backgroundColor: catalog.theme.success }]}
                  >
                    <Text style={styles.payBtnTxt}>Approve</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))
          )}
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (section === 'stores') {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: catalog.theme.canvas }]}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <TouchableOpacity onPress={() => setSection('hub')}>
            <Text style={[styles.backLink, { color: catalog.theme.primary }]}>&larr; Back to More</Text>
          </TouchableOpacity>
          <Text style={styles.title}>Switch Store</Text>
          {stores.length === 0 ? (
            <View style={styles.card}><Text style={styles.subText}>No stores found for this tenant.</Text></View>
          ) : stores.map((st) => {
            const active = st.id === activeStoreId;
            return (
              <TouchableOpacity key={st.id} onPress={async () => { await switchStore(st.id); setSection('hub'); }} style={[styles.card, active && { borderColor: catalog.theme.primary, borderWidth: 2 }]}>
                <View style={styles.rowBetween}>
                  <View>
                    <Text style={styles.itemName}>{st.name}</Text>
                    <Text style={styles.subText}>{st.code || `Store #${st.id}`}</Text>
                  </View>
                  <Text style={{ color: active ? catalog.theme.primary : '#94A3B8', fontWeight: '800' }}>{active ? 'Active' : 'Switch'}</Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </SafeAreaView>
    );
  }

  const expectedCash = (openingFloat || 0) + (cashInHand || 0);
  const countedNum = Number(countedInput || expectedCash);
  const variance = countedNum - expectedCash;
  const lowStockCount = products.filter((p) => p.stock <= 3).length;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: catalog.theme.canvas }]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.title}>More</Text>
        <Text style={styles.subText}>Role: {caps?.role_mode || 'manager'} • Profile: {catalog.profileCode}</Text>

        {isManager ? (
          <View style={styles.card}>
            <Text style={styles.kicker}>MANAGER SUMMARY</Text>
            <View style={styles.summaryRow}>
              <View style={styles.summaryCell}><Text style={styles.summaryLabel}>Today's Sales</Text><Text style={styles.summaryVal}>{catalog.currency} {todaySales.toLocaleString()}</Text></View>
              <View style={styles.summaryCell}><Text style={styles.summaryLabel}>Cash in Hand</Text><Text style={styles.summaryVal}>{catalog.currency} {cashInHand.toLocaleString()}</Text></View>
            </View>
            <View style={styles.summaryRow}>
              <View style={styles.summaryCell}><Text style={styles.summaryLabel}>Low Stock</Text><Text style={[styles.summaryVal, { color: catalog.theme.warning }]}>{lowStockCount}</Text></View>
              <View style={styles.summaryCell}><Text style={styles.summaryLabel}>Open Jobs</Text><Text style={styles.summaryVal}>{workOrders.filter(w => !['completed','done','closed','cancelled'].includes((w.status||'').toLowerCase())).length}</Text></View>
            </View>
          </View>
        ) : null}

        <View style={styles.menuGroup}>
          {!customersPromotedToTab ? (
            <TouchableOpacity onPress={() => setSection('customers')} style={styles.menuItem}>
              <Text style={styles.itemName}>Customers (Who Owes Me)</Text>
              <Text style={[styles.linkVal, { color: catalog.theme.warning }]}>&rarr;</Text>
            </TouchableOpacity>
          ) : null}
          {caps?.has_work_orders ? (
            <TouchableOpacity onPress={() => navigation.navigate('Jobs')} style={styles.menuItem}>
              <Text style={styles.itemName}>Work Orders / Jobs</Text>
              <Text style={styles.linkVal}>&rarr;</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity onPress={() => showSnackbar('Suppliers & Payouts')} style={styles.menuItem}>
            <Text style={styles.itemName}>Suppliers &amp; Payouts</Text>
            <Text style={styles.linkVal}>&rarr;</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setSection('reports')} style={styles.menuItem}>
            <Text style={styles.itemName}>Money &amp; Reports</Text>
            <Text style={styles.linkVal}>&rarr;</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setSection('approvals')} style={styles.menuItem}>
            <Text style={styles.itemName}>Approvals &amp; Staff PINs</Text>
            <View style={[styles.countPill, { backgroundColor: catalog.theme.danger }]}>
              <Text style={styles.countPillTxt}>{approvals.length}</Text>
            </View>
          </TouchableOpacity>
          {(isManager || caps?.can_switch_store) ? (
            <TouchableOpacity onPress={() => setSection('stores')} style={styles.menuItem}>
              <Text style={styles.itemName}>Switch Store</Text>
              <Text style={[styles.linkVal, { color: catalog.theme.primary }]}>{stores.find(s=>s.id===activeStoreId)?.name || `#${activeStoreId}`}</Text>
            </TouchableOpacity>
          ) : null}
          {(isManager || caps?.can_close_shift) ? (
            <TouchableOpacity onPress={() => { setFloatInput(String(openingFloat || 500)); setCountedInput(String((openingFloat||0)+(cashInHand||0))); setShiftModal(true); }} style={styles.menuItem}>
              <Text style={styles.itemName}>{shiftOpen ? 'End Day & Count Cash' : 'Start Day (Open Shift)'}</Text>
              <Text style={[styles.linkVal, { color: catalog.theme.primary }]}>{shiftOpen ? 'Close' : 'Open'}</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity onPress={() => syncBackendCatalogAndData()} style={styles.menuItem}>
            <Text style={styles.itemName}>Sync Catalog ({catalog.profileCode})</Text>
            <Text style={[styles.linkVal, { color: catalog.theme.primary }]}>↻</Text>
          </TouchableOpacity>
          {!catalog.loadedFromBackend ? (
            <TouchableOpacity
              onPress={() => {
                const next = catalog.businessVertical === 'cafe' ? 'retail' : 'cafe';
                setPreviewVertical(next);
                showSnackbar(`Switched preview to ${next === 'cafe' ? 'SME Cafe' : 'SME Retail'}`);
              }}
              style={styles.menuItem}
            >
              <Text style={styles.itemName}>
                Preview Mode: {catalog.businessVertical === 'cafe' ? 'SME Cafe' : 'SME Retail'}
              </Text>
              <Text style={[styles.linkVal, { color: catalog.theme.primary }]}>Switch</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        <TouchableOpacity
          onPress={async () => {
            await logout();
            navigation.getParent()?.replace('Login');
          }}
          style={styles.signOutBtn}
        >
          <Text style={styles.signOutTxt}>Sign Out</Text>
        </TouchableOpacity>
      </ScrollView>

      <Modal visible={shiftModal} transparent animationType="slide" onRequestClose={() => setShiftModal(false)}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>{shiftOpen ? 'End Day & Count Cash' : 'Start Day (Cash in Drawer)'}</Text>
            {!shiftOpen ? (
              <>
                <Text style={styles.sheetSub}>Enter starting cash float to open your shift.</Text>
                <TextInput value={floatInput} onChangeText={setFloatInput} keyboardType="numeric" style={styles.bigInput} />
                <TouchableOpacity onPress={async () => { await openShift(Number(floatInput || 0)); setShiftModal(false); }} style={[styles.sheetPrimary, { backgroundColor: catalog.theme.primary }]}>
                  <Text style={styles.sheetPrimaryText}>Start Day</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <Text style={styles.sheetSub}>Expected Cash: {catalog.currency} {expectedCash.toFixed(2)}</Text>
                <TextInput value={countedInput} onChangeText={setCountedInput} keyboardType="numeric" style={styles.bigInput} />
                <View style={[styles.varianceBox, { backgroundColor: Math.abs(variance) < 0.01 ? '#ECFDF5' : variance < 0 ? '#FFFBEB' : '#EFF6FF' }]}>
                  <Text style={styles.varianceText}>{Math.abs(variance) < 0.01 ? 'Exact Match (0.00)' : variance < 0 ? `Short by ${catalog.currency} ${Math.abs(variance).toFixed(2)}` : `Over by ${catalog.currency} ${variance.toFixed(2)}`}</Text>
                </View>
                <TouchableOpacity onPress={async () => { await closeShift(countedNum); setShiftModal(false); }} style={[styles.sheetPrimary, { backgroundColor: catalog.theme.primary }]}>
                  <Text style={styles.sheetPrimaryText}>Close Day & Save Summary</Text>
                </TouchableOpacity>
              </>
            )}
            <TouchableOpacity onPress={() => setShiftModal(false)} style={styles.cancelBtn}><Text style={styles.cancelText}>Cancel</Text></TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: 16, paddingBottom: 110, gap: 14 },
  title: { fontSize: 22, fontWeight: '800', color: '#0F172B' },
  kicker: { fontSize: 11, fontWeight: '800', color: '#94A3B8', letterSpacing: 0.8, marginBottom: 6 },
  summaryRow: { flexDirection: 'row', gap: 12 },
  summaryCell: { flex: 1, backgroundColor: '#F8FAFC', borderRadius: 12, padding: 10 },
  summaryLabel: { fontSize: 11, color: '#64748B', fontWeight: '700' },
  summaryVal: { fontSize: 16, fontWeight: '800', color: '#0F172B', marginTop: 4 },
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
  backLink: { fontSize: 14, fontWeight: '700' },
  menuGroup: { backgroundColor: '#FFFFFF', borderRadius: 18, borderWidth: 1, borderColor: '#E2E8F0', overflow: 'hidden' },
  menuItem: { padding: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: '#F1F5F9' },
  itemName: { fontSize: 15, fontWeight: '700', color: '#0F172B' },
  subText: { fontSize: 13, color: '#64748B', marginTop: 2 },
  linkVal: { fontSize: 16, fontWeight: '700', color: '#94A3B8' },
  countPill: { paddingHorizontal: 9, paddingVertical: 2, borderRadius: 99 },
  countPillTxt: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  summaryBanner: { borderRadius: 18, padding: 18 },
  bannerLabel: { color: 'rgba(255,255,255,0.7)', fontSize: 12 },
  bannerVal: { color: '#FFFFFF', fontSize: 26, fontWeight: '800', marginTop: 4 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 16, borderWidth: 1, borderColor: '#E2E8F0', gap: 10 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  actionRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  waBtn: { flex: 1, height: 42, borderRadius: 12, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  waBtnTxt: { fontSize: 13, fontWeight: '700' },
  payBtn: { flex: 1, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  payBtnTxt: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  rejectBtn: { flex: 1, height: 42, borderRadius: 12, borderWidth: 1, borderColor: '#CBD5E1', alignItems: 'center', justifyContent: 'center' },
  rejectTxt: { color: '#475569', fontSize: 13, fontWeight: '700' },
  reportBig: { fontSize: 26, fontWeight: '800', color: '#0F172B' },
  chartRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', height: 120, paddingTop: 12, gap: 8 },
  barCol: { flex: 1, alignItems: 'center', height: '100%', justifyContent: 'flex-end' },
  barFill: { width: '100%', borderTopLeftRadius: 8, borderTopRightRadius: 8 },
  barDay: { fontSize: 11, fontWeight: '700', color: '#64748B', marginTop: 4 },
  signOutBtn: { height: 50, borderRadius: 16, backgroundColor: '#FEF2F2', alignItems: 'center', justifyContent: 'center' },
  signOutTxt: { color: '#B91C1C', fontSize: 15, fontWeight: '700' },
});
