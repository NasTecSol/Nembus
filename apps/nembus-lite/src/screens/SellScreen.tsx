import React, { useState } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  Modal,
  TextInput,
  StyleSheet,
  SafeAreaView,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { OwnerPinModal } from '../components/OwnerPinModal';

const METHODS = ['Cash', 'Card', 'Bank Transfer', 'Split'];

export const SellScreen: React.FC = () => {
  const { width } = useWindowDimensions();
  const isTablet = width >= 768;
  const {
    catalog,
    products,
    cart,
    addToCart,
    stepCart,
    parkedBills,
    parkCurrentBill,
    resumeParkedBill,
    pastBills,
    voidPastBill,
    completeSale,
    showSnackbar,
  } = useApp();

  const [search, setSearch] = useState('');
  const [payOpen, setPayOpen] = useState(false);
  const [heldOpen, setHeldOpen] = useState(false);
  const [pastOpen, setPastOpen] = useState(false);
  const [payMethod, setPayMethod] = useState('Cash');
  const [discountPct, setDiscountPct] = useState(0);
  const [cashReceived, setCashReceived] = useState(100);
  const [specModal, setSpecModal] = useState<{ open: boolean; productId: number; productName: string; note: string }>({ open: false, productId: 0, productName: '', note: '' });
  const [specNotes, setSpecNotes] = useState<Record<number, string>>({});
  const [pinModal, setPinModal] = useState<{ open: boolean; reason: string; onOk: () => void }>({
    open: false,
    reason: '',
    onOk: () => {},
  });

  const filtered = products.filter((p) =>
    p.name.toLowerCase().includes(search.toLowerCase())
  );

  const subtotal = cart.reduce((s, c) => s + c.price * c.qty, 0);
  const discount = subtotal * (discountPct / 100);
  const total = Math.max(0, subtotal - discount);
  const itemCount = cart.reduce((s, c) => s + c.qty, 0);
  const change = Math.max(0, cashReceived - total);

  const openPayment = () => {
    setCashReceived(Math.ceil(total / 50) * 50 || 50);
    setPayOpen(true);
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: catalog.theme.canvas }]}>
      <View style={styles.header}>
        <Text style={styles.title}>Quick Bill</Text>
        <View style={styles.headerActions}>
          <TouchableOpacity
            onPress={() => setPastOpen(true)}
            style={styles.pastBtn}
          >
            <Text style={styles.pastText}>Bills</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => {
              if (cart.length > 0) {
                parkCurrentBill();
              } else {
                setHeldOpen(true);
              }
            }}
            style={styles.holdBtn}
          >
            <Text style={styles.holdText}>
              {cart.length > 0 ? 'Hold' : `Held (${parkedBills.length})`}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => {
              if (products[0]) {
                addToCart(products[0]);
                showSnackbar(`Scanned ${products[0].name}`);
              }
            }}
            style={[styles.scanBtn, { backgroundColor: catalog.theme.primary }]}
          >
            <Ionicons name="barcode-outline" size={20} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.searchBox}>
        <Ionicons name="search" size={18} color="#94A3B8" />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search item or scan barcode..."
          style={styles.searchInput}
        />
      </View>

      <FlatList
        data={filtered}
        key={isTablet ? 'tablet-3' : 'phone-2'}
        numColumns={isTablet ? 3 : 2}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={styles.grid}
        columnWrapperStyle={{ gap: 10 }}
        renderItem={({ item }) => {
          const line = cart.find((c) => c.productId === item.id);
          const stockColor =
            item.stock === 0
              ? catalog.theme.danger
              : item.stock <= 3
              ? catalog.theme.warning
              : catalog.theme.success;
          return (
            <View
              style={[
                styles.tile,
                line && { borderColor: catalog.theme.primary, borderWidth: 2 },
              ]}
            >
              <TouchableOpacity onPress={() => addToCart(item)} style={{ flex: 1 }}>
                <Text style={styles.tileName} numberOfLines={2}>
                  {item.name}
                </Text>
                <Text style={[styles.tileStock, { color: stockColor }]}>
                  ● {item.stock === 0 ? 'Out of stock' : `${item.stock} left`}
                </Text>
              </TouchableOpacity>
              <View style={styles.tileFooter}>
                <View>
                  <Text style={styles.tilePrice}>
                    {catalog.currency} {item.price}
                  </Text>
                  {specNotes[item.id] ? <Text style={styles.specBadge}>Spec saved</Text> : null}
                </View>
                <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                  <TouchableOpacity
                    onPress={() => setSpecModal({ open: true, productId: item.id, productName: item.name, note: specNotes[item.id] || '' })}
                    style={styles.specBtn}
                  >
                    <Text style={styles.specBtnTxt}>Spec</Text>
                  </TouchableOpacity>
                  {line ? (
                    <View style={styles.stepper}>
                      <TouchableOpacity
                        onPress={() => stepCart(item.id, -1)}
                        style={styles.stepBtn}
                      >
                        <Text style={styles.stepTxt}>-</Text>
                      </TouchableOpacity>
                      <Text style={styles.qtyTxt}>{line.qty}</Text>
                      <TouchableOpacity
                        onPress={() => stepCart(item.id, 1)}
                        style={[styles.stepBtn, { backgroundColor: catalog.theme.primary }]}
                      >
                        <Text style={[styles.stepTxt, { color: '#FFFFFF' }]}>+</Text>
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <TouchableOpacity
                      onPress={() => addToCart(item)}
                      style={[styles.addBtn, { backgroundColor: '#CCFBF1' }]}
                    >
                      <Text style={[styles.stepTxt, { color: catalog.theme.primary }]}>+</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            </View>
          );
        }}
      />

      {itemCount > 0 ? (
        <TouchableOpacity
          onPress={openPayment}
          style={[styles.payBar, { backgroundColor: catalog.theme.primary }]}
        >
          <Text style={styles.payBarText}>
            {itemCount} items • {catalog.currency} {total.toFixed(2)}
          </Text>
          <Text style={styles.payBarText}>Take Payment &rarr;</Text>
        </TouchableOpacity>
      ) : null}

      {/* Take Payment Sheet */}
      <Modal visible={payOpen} transparent animationType="slide" onRequestClose={() => setPayOpen(false)}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <View style={styles.sheetTop}>
              <Text style={styles.sheetTitle}>Take Payment</Text>
              <TouchableOpacity
                onPress={() => {
                  setPayOpen(false);
                  setPinModal({
                    open: true,
                    reason: 'Apply 15% Discount Override',
                    onOk: () => {
                      setDiscountPct(15);
                      setPayOpen(true);
                    },
                  });
                }}
              >
                <Text style={[styles.discLink, { color: catalog.theme.primary }]}>
                  + Discount (PIN)
                </Text>
              </TouchableOpacity>
            </View>

            <Text style={styles.bigTotal}>
              {catalog.currency} {total.toFixed(2)}
            </Text>

            <View style={styles.methodGrid}>
              {METHODS.map((m) => (
                <TouchableOpacity
                  key={m}
                  onPress={() => setPayMethod(m)}
                  style={[
                    styles.methodBtn,
                    payMethod === m && {
                      backgroundColor: catalog.theme.primary,
                      borderColor: catalog.theme.primary,
                    },
                  ]}
                >
                  <Text
                    style={[styles.methodTxt, payMethod === m && { color: '#FFFFFF' }]}
                  >
                    {m}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {payMethod === 'Cash' ? (
              <View style={{ marginBottom: 14 }}>
                <View style={styles.chipRow}>
                  {[total, 100, 200, 500].map((val, idx) => (
                    <TouchableOpacity
                      key={idx}
                      onPress={() => setCashReceived(val)}
                      style={[
                        styles.cashChip,
                        Math.abs(cashReceived - val) < 0.01 && {
                          backgroundColor: catalog.theme.navy,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.cashChipTxt,
                          Math.abs(cashReceived - val) < 0.01 && { color: '#FFFFFF' },
                        ]}
                      >
                        {idx === 0 ? 'Exact' : val}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <View style={styles.changeStrip}>
                  <Text style={styles.changeLabel}>Change to Return</Text>
                  <Text style={styles.changeVal}>
                    {catalog.currency} {change.toFixed(2)}
                  </Text>
                </View>
              </View>
            ) : null}

            <TouchableOpacity
              onPress={async () => {
                await completeSale(payMethod, total);
                setDiscountPct(0);
                setPayOpen(false);
              }}
              style={[styles.confirmBtn, { backgroundColor: catalog.theme.primary }]}
            >
              <Text style={styles.confirmTxt}>
                Complete &amp; Print Receipt {catalog.featureFlags.zatca ? '(ZATCA QR)' : ''}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity onPress={() => setPayOpen(false)} style={styles.cancelBtn}>
              <Text style={styles.cancelTxt}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Held / Parked Bills Sheet */}
      <Modal visible={heldOpen} transparent animationType="slide" onRequestClose={() => setHeldOpen(false)}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>Parked Bills</Text>
            {parkedBills.length === 0 ? (
              <Text style={styles.emptySheetTxt}>No parked bills right now.</Text>
            ) : (
              parkedBills.map((b) => (
                <TouchableOpacity
                  key={b.id}
                  onPress={() => {
                    resumeParkedBill(b.id);
                    setHeldOpen(false);
                  }}
                  style={styles.billRow}
                >
                  <View>
                    <Text style={styles.billTitle}>
                      {b.lines.length} items • {b.createdAt}
                    </Text>
                    <Text style={styles.billSub}>Tap to resume into Quick Bill</Text>
                  </View>
                  <Text style={styles.billTotal}>
                    {catalog.currency} {b.total.toFixed(2)}
                  </Text>
                </TouchableOpacity>
              ))
            )}
            <TouchableOpacity onPress={() => setHeldOpen(false)} style={styles.cancelBtn}>
              <Text style={styles.cancelTxt}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Past Bills & Void Sheet */}
      <Modal visible={pastOpen} transparent animationType="slide" onRequestClose={() => setPastOpen(false)}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>Past Bills &amp; Returns</Text>
            {pastBills.length === 0 ? (
              <Text style={styles.emptySheetTxt}>No bills recorded today yet.</Text>
            ) : (
              pastBills.slice(0, 6).map((b) => (
                <View key={b.id} style={styles.billRow}>
                  <View>
                    <Text style={styles.billTitle}>
                      {b.number} • {b.method} ({b.time})
                    </Text>
                    <Text
                      style={[
                        styles.billSub,
                        b.status === 'voided' && { color: catalog.theme.danger },
                      ]}
                    >
                      {b.status === 'voided' ? 'Voided' : `${b.itemsCount} items • Paid`}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    <Text style={styles.billTotal}>
                      {catalog.currency} {b.total.toFixed(2)}
                    </Text>
                    {b.status === 'paid' ? (
                      <TouchableOpacity
                        onPress={() => {
                          setPastOpen(false);
                          setPinModal({
                            open: true,
                            reason: `Void Bill ${b.number} (${catalog.currency} ${b.total.toFixed(2)})`,
                            onOk: () => voidPastBill(b.id),
                          });
                        }}
                      >
                        <Text style={{ color: catalog.theme.danger, fontSize: 12, fontWeight: '700' }}>
                          Void (PIN)
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </View>
              ))
            )}
            <TouchableOpacity onPress={() => setPastOpen(false)} style={styles.cancelBtn}>
              <Text style={styles.cancelTxt}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal visible={specModal.open} transparent animationType="slide" onRequestClose={() => setSpecModal({ open: false, productId: 0, productName: '', note: '' })}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>Spec / Measurement Note</Text>
            <Text style={{ color: '#64748B', marginTop: 6, marginBottom: 10 }}>{specModal.productName}</Text>
            <Text style={{ fontSize: 12, color: '#64748B', marginBottom: 6 }}>Capture size/color/measurements (e.g. Size 42, Blue, Chest 40, Waist 34)</Text>
            <TextInput
              value={specModal.note}
              onChangeText={(t) => setSpecModal((p) => ({ ...p, note: t }))}
              placeholder="Enter variant / measurement details..."
              style={[styles.searchInput, { marginLeft: 0, borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 12, paddingHorizontal: 12, height: 48 }]}
            />
            <TouchableOpacity
              onPress={() => {
                setSpecNotes((prev) => ({ ...prev, [specModal.productId]: specModal.note.trim() }));
                setSpecModal({ open: false, productId: 0, productName: '', note: '' });
                showSnackbar('Spec note saved for item');
              }}
              style={[styles.confirmBtn, { backgroundColor: catalog.theme.primary, marginTop: 14 }]}
            >
              <Text style={styles.confirmTxt}>Save Spec</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setSpecModal({ open: false, productId: 0, productName: '', note: '' })} style={styles.cancelBtn}>
              <Text style={styles.cancelTxt}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <OwnerPinModal
        visible={pinModal.open}
        reason={pinModal.reason}
        onClose={() => setPinModal((p) => ({ ...p, open: false }))}
        onAuthorized={() => {
          const fn = pinModal.onOk;
          setPinModal((p) => ({ ...p, open: false }));
          fn();
        }}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 },
  title: { fontSize: 22, fontWeight: '800', color: '#0F172B' },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pastBtn: { paddingHorizontal: 12, height: 40, borderRadius: 12, backgroundColor: '#F1F5F9', justifyContent: 'center' },
  pastText: { color: '#334155', fontWeight: '700', fontSize: 13 },
  holdBtn: { paddingHorizontal: 14, height: 40, borderRadius: 12, backgroundColor: '#FFFBEB', justifyContent: 'center' },
  holdText: { color: '#B45309', fontWeight: '700', fontSize: 13 },
  scanBtn: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  searchBox: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 16, marginBottom: 10, backgroundColor: '#FFFFFF', borderRadius: 14, borderWidth: 1, borderColor: '#E2E8F0', paddingHorizontal: 12, height: 46 },
  searchInput: { flex: 1, marginLeft: 8, fontSize: 15 },
  grid: { paddingHorizontal: 16, paddingBottom: 150, gap: 10 },
  tile: { flex: 1, backgroundColor: '#FFFFFF', borderRadius: 18, padding: 14, borderWidth: 1, borderColor: '#E2E8F0', minHeight: 124, justifyContent: 'space-between' },
  tileName: { fontSize: 15, fontWeight: '700', color: '#0F172B' },
  tileStock: { fontSize: 12, fontWeight: '700', marginTop: 6 },
  tileFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#F1F5F9' },
  tilePrice: { fontSize: 14, fontWeight: '800', color: '#0F172B' },
  specBadge: { fontSize: 10, fontWeight: '700', color: '#7C3AED', marginTop: 2 },
  specBtn: { paddingHorizontal: 8, height: 30, borderRadius: 8, borderWidth: 1, borderColor: '#CBD5E1', alignItems: 'center', justifyContent: 'center', backgroundColor: '#F8FAFC' },
  specBtnTxt: { fontSize: 10, fontWeight: '800', color: '#475569' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepBtn: { width: 32, height: 32, borderRadius: 10, backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center' },
  addBtn: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  stepTxt: { fontSize: 18, fontWeight: '800', color: '#0F172B' },
  qtyTxt: { fontSize: 14, fontWeight: '800', minWidth: 18, textAlign: 'center' },
  payBar: { position: 'absolute', bottom: 90, left: 16, right: 16, height: 54, borderRadius: 18, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', elevation: 5 },
  payBarText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,43,0.55)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 24 },
  sheetTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sheetTitle: { fontSize: 20, fontWeight: '800', color: '#0F172B' },
  discLink: { fontSize: 13, fontWeight: '700' },
  bigTotal: { fontSize: 32, fontWeight: '800', color: '#0F172B', textAlign: 'center', marginVertical: 14 },
  methodGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  methodBtn: { width: '48%', height: 48, borderRadius: 14, borderWidth: 1, borderColor: '#CBD5E1', alignItems: 'center', justifyContent: 'center' },
  methodTxt: { fontSize: 14, fontWeight: '700', color: '#334155' },
  chipRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  cashChip: { flex: 1, height: 42, borderRadius: 12, backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center' },
  cashChipTxt: { fontSize: 13, fontWeight: '700', color: '#0F172B' },
  changeStrip: { flexDirection: 'row', justifyContent: 'space-between', padding: 12, borderRadius: 12, backgroundColor: '#ECFDF5' },
  changeLabel: { color: '#065F46', fontWeight: '600' },
  changeVal: { color: '#065F46', fontWeight: '800', fontSize: 16 },
  confirmBtn: { height: 54, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  confirmTxt: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  cancelBtn: { alignItems: 'center', paddingTop: 14 },
  cancelTxt: { fontSize: 14, fontWeight: '600', color: '#64748B' },
  emptySheetTxt: { fontSize: 14, color: '#64748B', textAlign: 'center', paddingVertical: 20 },
  billRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#F1F5F9' },
  billTitle: { fontSize: 15, fontWeight: '700', color: '#0F172B' },
  billSub: { fontSize: 12, color: '#64748B', marginTop: 2 },
  billTotal: { fontSize: 15, fontWeight: '800', color: '#0F172B' },
});
