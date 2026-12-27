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
} from 'react-native';
import { useApp } from '../context/AppContext';

export const StockScreen: React.FC = () => {
  const { catalog, products, setProducts, showSnackbar } = useApp();
  const [tab, setTab] = useState<'items' | 'receive' | 'check' | 'transfer'>('items');
  const [addOpen, setAddOpen] = useState(false);
  const [showMoreOptions, setShowMoreOptions] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPrice, setNewPrice] = useState('');

  const itemsTitle = catalog.labelOverrides?.inventory_products || 'My Items';

  const fmtQty = (n: number) => {
    if (!Number.isFinite(n)) return '0';
    const rounded = Math.round(n * 1000) / 1000;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
  };

  const adjustStock = (id: number, delta: number) => {
    setProducts((prev) =>
      prev.map((p) => (p.id === id ? { ...p, stock: Math.max(0, Number((p.stock + delta).toFixed(3))) } : p))
    );
  };

  const adjustCount = (id: number, delta: number) => {
    setProducts((prev) =>
      prev.map((p) =>
        p.id === id ? { ...p, countedStock: Math.max(0, Number((p.countedStock + delta).toFixed(3))) } : p
      )
    );
  };

  const saveNewItem = () => {
    const name = newName.trim() || 'Organic Honey 500g';
    const price = Number(newPrice || 65);
    setProducts((prev) => [
      { id: Date.now(), name, category: 'All', price, stock: 10, systemStock: 10, countedStock: 10 },
      ...prev,
    ]);
    setNewName('');
    setNewPrice('');
    setShowMoreOptions(false);
    setAddOpen(false);
    showSnackbar(`Added "${name}" (Auto-SKU generated)`);
  };

  const segments: Array<[typeof tab, string]> = [
    ['items', itemsTitle],
    ['receive', 'Receive'],
    ['check', 'Check & Fix'],
  ];
  if (catalog.featureFlags.multi_branch) {
    segments.push(['transfer', 'Move Branch']);
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: catalog.theme.canvas }]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.header}>
          <Text style={styles.title}>Stock</Text>
          <TouchableOpacity
            onPress={() => setAddOpen(true)}
            style={[styles.addBtn, { backgroundColor: catalog.theme.primary }]}
          >
            <Text style={styles.addBtnText}>+ Add Item</Text>
          </TouchableOpacity>
        </View>
        <Text style={styles.subText}>Variant/UOM stock view: decimal counts supported for raw materials (e.g. 14.5 MTR).</Text>

        <View style={styles.segBar}>
          {segments.map(([k, label]) => (
            <TouchableOpacity
              key={k}
              onPress={() => setTab(k)}
              style={[
                styles.segBtn,
                tab === k && { backgroundColor: catalog.theme.primary },
              ]}
            >
              <Text style={[styles.segTxt, tab === k && { color: '#FFFFFF' }]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {tab === 'items' ? (
          <View style={{ gap: 10 }}>
            {products.map((p) => (
              <View key={p.id} style={styles.itemCard}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.itemName}>{p.name}</Text>
                  <Text style={styles.itemPrice}>
                    {catalog.currency} {p.price} {p.category ? `• ${p.category}` : ''} {!Number.isInteger(p.stock) ? '• decimal UOM' : ''}
                  </Text>
                </View>
                <View style={styles.stepper}>
                  <TouchableOpacity onPress={() => adjustStock(p.id, -1)} style={styles.stepBtn}>
                    <Text style={styles.stepTxt}>-</Text>
                  </TouchableOpacity>
                  <Text style={styles.qtyVal}>{fmtQty(p.stock)}</Text>
                  <TouchableOpacity
                    onPress={() => adjustStock(p.id, 1)}
                    style={[styles.stepBtn, { backgroundColor: catalog.theme.primary }]}
                  >
                    <Text style={[styles.stepTxt, { color: '#FFFFFF' }]}>+</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </View>
        ) : null}

        {tab === 'receive' ? (
          <View style={styles.card}>
            <Text style={styles.itemName}>Receive New Stock</Text>
            <Text style={styles.subText}>
              Pick supplier (optional), item, quantity, and cost to restock immediately.
            </Text>
            <TouchableOpacity
              onPress={() => showSnackbar('Received +20 units into Main Store')}
              style={[styles.primaryBtn, { backgroundColor: catalog.theme.primary }]}
            >
              <Text style={styles.primaryBtnTxt}>Receive Stock</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {tab === 'check' ? (
          <View style={{ gap: 10 }}>
            {products.slice(0, 5).map((p) => {
              const diff = p.countedStock - p.systemStock;
              return (
                <View key={p.id} style={styles.itemCard}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemName}>{p.name}</Text>
                    <Text style={styles.subText}>System: {fmtQty(p.systemStock)} {(!Number.isInteger(p.systemStock) ? ' (decimal/UOM)' : '')}</Text>
                  </View>
                  <View style={styles.stepper}>
                    <Text
                      style={[
                        styles.diffPill,
                        {
                          color:
                            diff === 0
                              ? catalog.theme.success
                              : diff < 0
                              ? catalog.theme.warning
                              : '#2563EB',
                        },
                      ]}
                    >
                      {diff === 0 ? 'Match' : diff < 0 ? `${diff}` : `+${diff}`}
                    </Text>
                    <TouchableOpacity onPress={() => adjustCount(p.id, -1)} style={styles.stepBtn}>
                      <Text style={styles.stepTxt}>-</Text>
                    </TouchableOpacity>
                    <Text style={styles.qtyVal}>{fmtQty(p.countedStock)}</Text>
                    <TouchableOpacity
                      onPress={() => adjustCount(p.id, 1)}
                      style={[styles.stepBtn, { backgroundColor: catalog.theme.navy }]}
                    >
                      <Text style={[styles.stepTxt, { color: '#FFFFFF' }]}>+</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })}
            <TouchableOpacity
              onPress={() => showSnackbar('Shelf stock reconciled & updated')}
              style={[styles.primaryBtn, { backgroundColor: catalog.theme.primary }]}
            >
              <Text style={styles.primaryBtnTxt}>Fix &amp; Update Stock</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {tab === 'transfer' ? (
          <View style={styles.card}>
            <Text style={styles.itemName}>Move Stock Between Branches</Text>
            <Text style={styles.subText}>Enabled via backend multi_branch catalog flag.</Text>
            <TouchableOpacity
              onPress={() => showSnackbar('Transfer request created')}
              style={[styles.primaryBtn, { backgroundColor: catalog.theme.primary }]}
            >
              <Text style={styles.primaryBtnTxt}>Move Stock Now</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </ScrollView>

      {/* Progressive Disclosure Add New Item Modal */}
      <Modal visible={addOpen} transparent animationType="slide" onRequestClose={() => setAddOpen(false)}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>Add New Item</Text>
            <Text style={styles.subText}>SKU, unit &amp; tax are set automatically.</Text>
            <TextInput
              value={newName}
              onChangeText={setNewName}
              placeholder="Item Name *"
              style={styles.input}
            />
            <TextInput
              value={newPrice}
              onChangeText={setNewPrice}
              placeholder={`Selling Price (${catalog.currency}) *`}
              keyboardType="numeric"
              style={styles.input}
            />
            <TouchableOpacity
              onPress={() => setShowMoreOptions((v) => !v)}
              style={styles.moreToggle}
            >
              <Text style={styles.moreToggleTxt}>
                {showMoreOptions ? '▾ Hide More Options' : '▸ More Options (Cost, Low-Stock, Barcode)'}
              </Text>
            </TouchableOpacity>
            {showMoreOptions ? (
              <View style={{ gap: 8, marginBottom: 12 }}>
                <TextInput placeholder="Cost Price (Optional)" keyboardType="numeric" style={styles.input} />
                <TextInput placeholder="Low-Stock Alert (Default: 5)" keyboardType="numeric" style={styles.input} />
              </View>
            ) : null}
            <TouchableOpacity
              onPress={saveNewItem}
              style={[styles.primaryBtn, { backgroundColor: catalog.theme.primary }]}
            >
              <Text style={styles.primaryBtnTxt}>Save Item</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setAddOpen(false)} style={styles.cancelBtn}>
              <Text style={styles.cancelTxt}>Cancel</Text>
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
  title: { fontSize: 22, fontWeight: '800', color: '#0F172B' },
  addBtn: { paddingHorizontal: 14, height: 42, borderRadius: 12, justifyContent: 'center' },
  addBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  segBar: { flexDirection: 'row', backgroundColor: '#FFFFFF', padding: 4, borderRadius: 14, borderWidth: 1, borderColor: '#E2E8F0', gap: 4 },
  segBtn: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  segTxt: { fontSize: 12, fontWeight: '700', color: '#475569' },
  itemCard: { backgroundColor: '#FFFFFF', borderRadius: 16, padding: 14, borderWidth: 1, borderColor: '#E2E8F0', flexDirection: 'row', alignItems: 'center', gap: 10 },
  itemName: { fontSize: 15, fontWeight: '700', color: '#0F172B' },
  itemPrice: { fontSize: 13, color: '#64748B', marginTop: 2, fontWeight: '600' },
  subText: { fontSize: 13, color: '#64748B', marginTop: 4 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stepBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center' },
  stepTxt: { fontSize: 18, fontWeight: '800', color: '#0F172B' },
  qtyVal: { fontSize: 15, fontWeight: '800', minWidth: 24, textAlign: 'center' },
  diffPill: { fontSize: 12, fontWeight: '800', marginRight: 4 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 18, borderWidth: 1, borderColor: '#E2E8F0', gap: 10 },
  primaryBtn: { height: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  primaryBtnTxt: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,43,0.55)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 24 },
  sheetTitle: { fontSize: 20, fontWeight: '800', color: '#0F172B' },
  input: { height: 48, borderRadius: 12, borderWidth: 1, borderColor: '#CBD5E1', paddingHorizontal: 14, fontSize: 15, marginTop: 10 },
  moreToggle: { paddingVertical: 12 },
  moreToggleTxt: { fontSize: 13, fontWeight: '700', color: '#475569' },
  cancelBtn: { alignItems: 'center', paddingTop: 12 },
  cancelTxt: { fontSize: 14, fontWeight: '600', color: '#64748B' },
});
