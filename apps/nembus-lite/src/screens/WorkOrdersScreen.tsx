import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  SafeAreaView,
  RefreshControl,
  Modal,
} from 'react-native';
import { useApp } from '../context/AppContext';
import { WorkOrder } from '../types';

const STATUS_FILTERS = ['all', 'open', 'in_progress', 'ready', 'completed'] as const;

export const WorkOrdersScreen: React.FC = () => {
  const { catalog, workOrders, workOrderStages, refreshWorkOrders, transitionWorkOrder, isSyncing, showSnackbar } = useApp();
  const [filter, setFilter] = useState<(typeof STATUS_FILTERS)[number]>('all');
  const [selected, setSelected] = useState<WorkOrder | null>(null);
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => {
    if (filter === 'all') return workOrders;
    return workOrders.filter((w) => {
      const s = (w.status || '').toLowerCase();
      if (filter === 'open') return s === 'open' || s === 'pending' || s === 'queued';
      if (filter === 'in_progress') return s === 'in_progress' || s === 'in-progress' || s === 'active';
      if (filter === 'ready') return s === 'ready' || s === 'ready_for_pickup';
      if (filter === 'completed') return s === 'completed' || s === 'done' || s === 'closed';
      return true;
    });
  }, [workOrders, filter]);

  const allowedNextStages = (wo: WorkOrder): string[] => {
    if (!workOrderStages.length) return [];
    const current = workOrderStages.find((s) => s.code === wo.stage_code);
    if (current?.is_terminal) return [];
    if (current?.allowed_next && current.allowed_next.length > 0) {
      return current.allowed_next;
    }
    const idx = workOrderStages.findIndex((s) => s.code === wo.stage_code);
    if (idx >= 0 && idx < workOrderStages.length - 1) return [workOrderStages[idx + 1].code];
    if (idx === -1) return [workOrderStages[0].code];
    return [];
  };

  const nextStageCode = (wo: WorkOrder): string | null => {
    const nexts = allowedNextStages(wo);
    return nexts.length > 0 ? nexts[0] : null;
  };

  const onTransition = async (wo: WorkOrder, targetCode?: string) => {
    const next = targetCode || nextStageCode(wo);
    if (!next) {
      showSnackbar('No next stage configured');
      return;
    }
    setBusy(true);
    try {
      await transitionWorkOrder(wo.id, next, `Moved from Nembus Lite`);
      setSelected((cur) => (cur && cur.id === wo.id ? { ...cur, stage_code: next, stage_name: stageLabel(next) } : cur));
    } finally {
      setBusy(false);
    }
  };

  const stageLabel = (code?: string) => {
    if (!code) return '-';
    const st = workOrderStages.find((s) => s.code === code);
    return st?.name || code;
  };

  const specEntries = (snap: Record<string, any> | null | undefined) => {
    if (!snap || typeof snap !== 'object') return [];
    const source = snap.values && typeof snap.values === 'object' ? snap.values : snap;
    return Object.entries(source).slice(0, 16);
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: catalog.theme.canvas }]}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl refreshing={isSyncing} onRefresh={refreshWorkOrders} />}
      >
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.title}>Work Orders / Jobs</Text>
            <Text style={styles.sub}>{filtered.length} shown • {workOrders.length} total</Text>
          </View>
          <TouchableOpacity onPress={refreshWorkOrders} style={[styles.refreshBtn, { borderColor: catalog.theme.primary }]}>
            <Text style={[styles.refreshTxt, { color: catalog.theme.primary }]}>Refresh</Text>
          </TouchableOpacity>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
          {STATUS_FILTERS.map((f) => (
            <TouchableOpacity
              key={f}
              onPress={() => setFilter(f)}
              style={[styles.filterChip, filter === f && { backgroundColor: catalog.theme.primary, borderColor: catalog.theme.primary }]}
            >
              <Text style={[styles.filterTxt, filter === f && { color: '#FFFFFF' }]}>{f.replace('_', ' ')}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {filtered.length === 0 ? (
          <View style={styles.card}>
            <Text style={styles.emptyTitle}>No work orders</Text>
            <Text style={styles.sub}>New production jobs will appear here when sales orders with specs are confirmed.</Text>
          </View>
        ) : (
          filtered.map((wo) => (
            <TouchableOpacity key={wo.id} style={styles.card} onPress={() => setSelected(wo)}>
              <View style={styles.rowBetween}>
                <Text style={styles.cardTitle}>{wo.wo_number || `WO-${wo.id}`}</Text>
                <View style={[styles.statusPill, { backgroundColor: '#F1F5F9' }]}>
                  <Text style={styles.statusPillTxt}>{wo.status || 'open'}</Text>
                </View>
              </View>
              <Text style={styles.meta}>{wo.product_name || 'Product'} {wo.quantity ? `• Qty ${wo.quantity}` : ''}</Text>
              <Text style={styles.meta}>Customer: {wo.customer_name || '-'}</Text>
              <Text style={styles.meta}>Stage: {stageLabel(wo.stage_code) || wo.stage_name || '-'}</Text>
              {wo.due_date ? <Text style={styles.meta}>Due: {String(wo.due_date).slice(0, 10)}</Text> : null}
              <View style={styles.actionRow}>
                <TouchableOpacity onPress={() => setSelected(wo)} style={[styles.secondaryBtn, { borderColor: '#CBD5E1' }]}>
                  <Text style={styles.secondaryTxt}>View Details</Text>
                </TouchableOpacity>
                {nextStageCode(wo) ? (
                  <TouchableOpacity disabled={busy} onPress={() => onTransition(wo)} style={[styles.primaryBtn, { backgroundColor: catalog.theme.primary, opacity: busy ? 0.6 : 1 }]}>
                    <Text style={styles.primaryTxt}>Move to {stageLabel(nextStageCode(wo)!)}</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </TouchableOpacity>
          ))
        )}
      </ScrollView>

      <Modal visible={!!selected} transparent animationType="slide" onRequestClose={() => setSelected(null)}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            {selected ? (
              <ScrollView contentContainerStyle={{ gap: 10 }}>
                <Text style={styles.sheetTitle}>{selected.wo_number || `WO-${selected.id}`}</Text>
                <Text style={styles.meta}>Status: {selected.status} • Stage: {stageLabel(selected.stage_code) || selected.stage_name || '-'}</Text>
                <Text style={styles.meta}>Customer: {selected.customer_name || '-'}</Text>
                <Text style={styles.meta}>Product: {selected.product_name || '-'} {selected.quantity ? `(Qty ${selected.quantity})` : ''}</Text>
                {selected.sales_order_number ? <Text style={styles.meta}>Sales Order: {selected.sales_order_number}</Text> : null}
                {selected.assigned_partner_name ? <Text style={styles.meta}>Assigned: {selected.assigned_partner_name}</Text> : null}
                {selected.due_date ? <Text style={styles.meta}>Due: {String(selected.due_date).slice(0, 10)}</Text> : null}

                <Text style={[styles.sectionTitle, { marginTop: 6 }]}>Measurements / Spec Snapshot</Text>
                {specEntries(selected.spec_snapshot).length === 0 ? (
                  <Text style={styles.meta}>No spec snapshot captured.</Text>
                ) : (
                  specEntries(selected.spec_snapshot).map(([k, v]) => (
                    <View key={k} style={styles.specRow}>
                      <Text style={styles.specKey}>{k}</Text>
                      <Text style={styles.specVal}>{typeof v === 'object' ? JSON.stringify(v) : String(v)}</Text>
                    </View>
                  ))
                )}

                {allowedNextStages(selected).length > 0 ? (
                  <View style={{ gap: 8, marginTop: 8 }}>
                    {allowedNextStages(selected).map((code) => (
                      <TouchableOpacity
                        key={code}
                        disabled={busy}
                        onPress={() => onTransition(selected, code)}
                        style={[styles.primaryBtn, { backgroundColor: catalog.theme.primary, opacity: busy ? 0.6 : 1 }]}
                      >
                        <Text style={styles.primaryTxt}>Transition to {stageLabel(code)}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                ) : (
                  <View style={[styles.secondaryBtn, { marginTop: 8 }]}>
                    <Text style={styles.secondaryTxt}>No further stage</Text>
                  </View>
                )}
                <TouchableOpacity onPress={() => setSelected(null)} style={styles.cancelBtn}>
                  <Text style={styles.cancelText}>Close</Text>
                </TouchableOpacity>
              </ScrollView>
            ) : null}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: 16, paddingBottom: 120, gap: 12 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  title: { fontSize: 22, fontWeight: '800', color: '#0F172B' },
  sub: { fontSize: 13, color: '#64748B', marginTop: 2 },
  refreshBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1 },
  refreshTxt: { fontWeight: '700', fontSize: 12 },
  filterRow: { gap: 8, paddingVertical: 4 },
  filterChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: '#CBD5E1', backgroundColor: '#FFFFFF' },
  filterTxt: { fontSize: 12, fontWeight: '700', color: '#475569', textTransform: 'capitalize' },
  card: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 16, borderWidth: 1, borderColor: '#E2E8F0', gap: 6 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { fontSize: 16, fontWeight: '800', color: '#0F172B' },
  meta: { fontSize: 13, color: '#475569' },
  statusPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  statusPillTxt: { fontSize: 11, fontWeight: '800', color: '#334155', textTransform: 'capitalize' },
  actionRow: { flexDirection: 'row', gap: 10, marginTop: 8 },
  primaryBtn: { flex: 1, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  primaryTxt: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  secondaryBtn: { flex: 1, height: 42, borderRadius: 12, borderWidth: 1, borderColor: '#CBD5E1', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  secondaryTxt: { color: '#475569', fontSize: 12, fontWeight: '700' },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: '#0F172B' },
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,43,0.55)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, maxHeight: '85%' },
  sheetTitle: { fontSize: 20, fontWeight: '800', color: '#0F172B' },
  sectionTitle: { fontSize: 14, fontWeight: '800', color: '#0F172B' },
  specRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: '#F1F5F9' },
  specKey: { fontSize: 13, fontWeight: '700', color: '#334155', flex: 1 },
  specVal: { fontSize: 13, color: '#475569', flex: 1, textAlign: 'right' },
  cancelBtn: { alignItems: 'center', paddingTop: 12, paddingBottom: 6 },
  cancelText: { fontSize: 14, fontWeight: '600', color: '#64748B' },
});
