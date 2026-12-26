import React from 'react';
import { View, TouchableOpacity, Text, StyleSheet } from 'react-native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { SplashScreen } from '../screens/SplashScreen';
import { TenantSelectScreen } from '../screens/TenantSelectScreen';
import { LoginScreen } from '../screens/LoginScreen';
import { HomeScreen } from '../screens/HomeScreen';
import { SellScreen } from '../screens/SellScreen';
import { OrdersTablesScreen } from '../screens/OrdersTablesScreen';
import { CustomersScreen } from '../screens/CustomersScreen';
import { StockScreen } from '../screens/StockScreen';
import { MoreScreen } from '../screens/MoreScreen';
import { WorkOrdersScreen } from '../screens/WorkOrdersScreen';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

const MainTabs: React.FC = () => {
  const { catalog } = useApp();
  const isCafe = catalog.businessVertical === 'cafe' || catalog.featureFlags.table_service === true;
  const hasWorkOrders = !!catalog.roleCapabilities?.has_work_orders;
  const showCustomersTab = !isCafe && (catalog.featureFlags.customers_tab !== false);

  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: catalog.theme.primary,
        tabBarInactiveTintColor: '#94A3B8',
        tabBarStyle: {
          height: 72,
          paddingBottom: 10,
          paddingTop: 6,
          backgroundColor: '#FFFFFF',
          borderTopColor: '#E2E8F0',
        },
        tabBarLabelStyle: {
          fontSize: 12,
          fontWeight: '700',
        },
      }}
    >
      <Tab.Screen
        name="Home"
        component={HomeScreen}
        options={{
          tabBarIcon: ({ color, size }) => <Ionicons name="home-outline" size={size} color={color} />,
        }}
      />

      {isCafe ? (
        <Tab.Screen
          name="Tables"
          component={OrdersTablesScreen}
          options={{
            tabBarLabel: catalog.labelOverrides?.restaurant_dining || 'Tables',
            tabBarIcon: ({ color, size }) => <Ionicons name="restaurant-outline" size={size} color={color} />,
          }}
        />
      ) : showCustomersTab ? (
        <Tab.Screen
          name="Customers"
          component={CustomersScreen}
          options={{
            tabBarLabel: catalog.labelOverrides?.customers || 'Customers',
            tabBarIcon: ({ color, size }) => <Ionicons name="people-outline" size={size} color={color} />,
          }}
        />
      ) : (
        <Tab.Screen
          name="Orders"
          component={OrdersTablesScreen}
          options={{
            tabBarIcon: ({ color, size }) => <Ionicons name="receipt-outline" size={size} color={color} />,
          }}
        />
      )}

      <Tab.Screen
        name="Sell"
        component={SellScreen}
        options={{
          tabBarLabel: () => null,
          tabBarButton: (props) => (
            <TouchableOpacity onPress={props.onPress} activeOpacity={0.85} style={styles.fabWrap}>
              <View style={[styles.fab, { backgroundColor: catalog.theme.primary }]}>
                <Ionicons name="add" size={30} color="#FFFFFF" />
              </View>
              <Text style={[styles.fabLabel, { color: catalog.theme.primary }]}>Sell</Text>
            </TouchableOpacity>
          ),
        }}
      />

      <Tab.Screen
        name="Stock"
        component={StockScreen}
        options={{
          tabBarIcon: ({ color, size }) => <Ionicons name="cube-outline" size={size} color={color} />,
        }}
      />

      {hasWorkOrders ? (
        <Tab.Screen
          name="Jobs"
          component={WorkOrdersScreen}
          options={{
            tabBarLabel: 'Jobs',
            tabBarIcon: ({ color, size }) => <Ionicons name="construct-outline" size={size} color={color} />,
          }}
        />
      ) : null}

      <Tab.Screen
        name="More"
        component={MoreScreen}
        options={{
          tabBarIcon: ({ color, size }) => <Ionicons name="menu-outline" size={size} color={color} />,
        }}
      />
    </Tab.Navigator>
  );
};

export const RootNavigator: React.FC = () => (
  <Stack.Navigator initialRouteName="Splash" screenOptions={{ headerShown: false }}>
    <Stack.Screen name="Splash" component={SplashScreen} />
    <Stack.Screen name="TenantSelect" component={TenantSelectScreen} />
    <Stack.Screen name="Login" component={LoginScreen} />
    <Stack.Screen name="MainTabs" component={MainTabs} />
  </Stack.Navigator>
);

const styles = StyleSheet.create({
  fabWrap: {
    top: -20,
    alignItems: 'center',
    justifyContent: 'center',
    width: 72,
  },
  fab: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 4,
    borderColor: '#F5F6F8',
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
  },
  fabLabel: {
    fontSize: 12,
    fontWeight: '800',
    marginTop: 2,
  },
});
