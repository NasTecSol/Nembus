import React, { useEffect } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useApp } from '../context/AppContext';

export const UndoSnackbar: React.FC = () => {
  const { snackbar, hideSnackbar, catalog } = useApp();

  useEffect(() => {
    if (!snackbar.visible) return;
    const t = setTimeout(() => hideSnackbar(), 3200);
    return () => clearTimeout(t);
  }, [snackbar, hideSnackbar]);

  if (!snackbar.visible) return null;

  return (
    <View style={[styles.container, { backgroundColor: catalog.theme.navy }]}>
      <Text style={styles.message} numberOfLines={2}>
        {snackbar.message}
      </Text>
      {snackbar.onUndo ? (
        <TouchableOpacity
          onPress={() => {
            snackbar.onUndo?.();
            hideSnackbar();
          }}
          style={styles.undoBtn}
        >
          <Text style={[styles.undoText, { color: catalog.theme.accent }]}>UNDO</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    bottom: 92,
    left: 16,
    right: 16,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
  message: { color: '#FFFFFF', fontSize: 14, fontWeight: '500', flex: 1 },
  undoBtn: { marginLeft: 12, paddingHorizontal: 8, paddingVertical: 4 },
  undoText: { fontSize: 13, fontWeight: '800', letterSpacing: 0.6 },
});
