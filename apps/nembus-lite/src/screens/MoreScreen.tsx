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
  } = useApp();

  const [section, setSection] = useState<'hub' | 'customers' | 'reports' | 'approvals'>('hub');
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

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: catalog.theme.canvas }]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.title}>More</Text>

        <View style={styles.menuGroup}>
          {!customersPromotedToTab ? (
            <TouchableOpacity onPress={() => setSection('customers')} style={styles.menuItem}>
              <Text style={styles.itemName}>Customers (Who Owes Me)</Text>
              <Text style={[styles.linkVal, { color: catalog.theme.warning }]}>&rarr;</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            onPress={() => showSnackbar('Suppliers & Payouts')}
            style={styles.menuItem}
          >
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
          <TouchableOpacity
            onPress={() => syncBackendCatalogAndData()}
            style={styles.menuItem}
          >
            <Text style={styles.itemName}>
              Sync Catalog ({catalog.profileCode})
            </Text>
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
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: 16, paddingBottom: 110, gap: 14 },
  title: { fontSize: 22, fontWeight: '800', color: '#0F172B' },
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
