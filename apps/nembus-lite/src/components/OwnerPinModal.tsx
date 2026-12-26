import React, { useState } from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';

interface OwnerPinModalProps {
  visible: boolean;
  reason: string;
  onClose: () => void;
  onAuthorized: (pin: string) => void;
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'back'];

export const OwnerPinModal: React.FC<OwnerPinModalProps> = ({
  visible,
  reason,
  onClose,
  onAuthorized,
}) => {
  const { catalog } = useApp();
  const [pin, setPin] = useState('');

  const handlePress = (key: string) => {
    if (key === 'back') {
      setPin((p) => p.slice(0, -1));
      return;
    }
    if (pin.length >= 4) return;
    const next = pin + key;
    setPin(next);
    if (next.length === 4) {
      setTimeout(() => {
        setPin('');
        onAuthorized(next);
      }, 150);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={[styles.iconCircle, { backgroundColor: catalog.theme.navy }]}>
            <Ionicons name="lock-closed" size={24} color="#FFFFFF" />
          </View>
          <Text style={styles.title}>Ask Owner (Enter PIN)</Text>
          <Text style={styles.subtitle}>{reason}</Text>

          <View style={styles.dotsRow}>
            {[0, 1, 2, 3].map((idx) => (
              <View
                key={idx}
                style={[
                  styles.dot,
                  idx < pin.length && {
                    backgroundColor: catalog.theme.primary,
                    borderColor: catalog.theme.primary,
                  },
                ]}
              />
            ))}
          </View>

          <View style={styles.pad}>
            {KEYS.map((k, idx) =>
              k === '' ? (
                <View key={idx} style={styles.keyEmpty} />
              ) : (
                <TouchableOpacity
                  key={idx}
                  style={styles.keyBtn}
                  onPress={() => handlePress(k)}
                  activeOpacity={0.7}
                >
                  {k === 'back' ? (
                    <Ionicons name="backspace-outline" size={22} color="#0F172B" />
                  ) : (
                    <Text style={styles.keyText}>{k}</Text>
                  )}
                </TouchableOpacity>
              )
            )}
          </View>

          <TouchableOpacity
            onPress={() => {
              setPin('');
              onClose();
            }}
            style={styles.cancelBtn}
          >
            <Text style={styles.cancelText}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 43, 0.55)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 24,
    alignItems: 'center',
  },
  iconCircle: {
    width: 52,
    height: 52,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  title: { fontSize: 19, fontWeight: '700', color: '#0F172B' },
  subtitle: { fontSize: 13, color: '#64748B', marginTop: 4, textAlign: 'center' },
  dotsRow: { flexDirection: 'row', gap: 16, marginVertical: 20 },
  dot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#CBD5E1',
  },
  pad: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    width: 260,
    justifyContent: 'space-between',
    rowGap: 12,
  },
  keyBtn: {
    width: 78,
    height: 54,
    borderRadius: 14,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyEmpty: { width: 78, height: 54 },
  keyText: { fontSize: 22, fontWeight: '700', color: '#0F172B' },
  cancelBtn: { marginTop: 18, padding: 10 },
  cancelText: { fontSize: 14, fontWeight: '600', color: '#64748B' },
});
