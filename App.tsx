/**
 * Omikuji Tracker — single-file Expo / React Native app
 *
 * Tabs
 *  1. Log    — pick image, fill form, add predictions, save
 *  2. My     — scrollable list of slips + detail modal
 *  3. Check  — global prediction checklist with elapsed-time stamp
 *
 * Storage  : @react-native-async-storage/async-storage
 * Icons    : @expo/vector-icons  (Ionicons)
 * Picker   : expo-image-picker
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Dimensions,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';

// ─── Types ────────────────────────────────────────────────────────────────────

interface Prediction {
  id: string;
  text: string;
  isCompleted: boolean;
  completedAt?: string; // ISO string
}

interface Omikuji {
  id: string;
  shrineName: string;
  fortuneRank: string;
  dateDrawn: string; // ISO string
  imageUri: string | null;
  predictions: Prediction[];
}

type TabName = 'log' | 'my' | 'check';

// ─── Constants ────────────────────────────────────────────────────────────────

const STORAGE_KEY = '@omikuji_slips_v1';

const FORTUNE_RANKS = [
  { label: '大吉  Daikichi', value: 'Daikichi', color: '#C0392B' },
  { label: '吉  Kichi', value: 'Kichi', color: '#2C7A4B' },
  { label: '中吉  Chu-kichi', value: 'Chu-kichi', color: '#2471A3' },
  { label: '小吉  Sho-kichi', value: 'Sho-kichi', color: '#7D6608' },
  { label: '末吉  Sue-kichi', value: 'Sue-kichi', color: '#6C3483' },
  { label: '凶  Kyo', value: 'Kyo', color: '#717D7E' },
];

const RANK_COLOR: Record<string, string> = Object.fromEntries(
  FORTUNE_RANKS.map((r) => [r.value, r.color])
);

const C = {
  bg: '#FDFBF7',
  card: '#FFFFFF',
  border: '#E8E0D5',
  text: '#2C2C2C',
  muted: '#888880',
  accent: '#C0392B',
  accentSoft: '#F9EBEA',
  tabActive: '#C0392B',
  tabInact: '#B0A898',
  shadow: '#00000015',
};

const { width: SCREEN_W } = Dimensions.get('window');

// ─── Helpers ─────────────────────────────────────────────────────────────────

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

/** Load all slips from AsyncStorage */
async function loadSlips(): Promise<Omikuji[]> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

/** Persist all slips to AsyncStorage */
async function saveSlips(slips: Omikuji[]): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(slips));
}

/** Human-readable elapsed time between two ISO strings */
function elapsed(from: string, to: string): string {
  const ms = new Date(to).getTime() - new Date(from).getTime();
  const hours = Math.floor(ms / 3_600_000);
  const days = Math.floor(ms / 86_400_000);
  const months = Math.floor(days / 30);
  if (hours < 1) return 'just now';
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'}`;
  if (days < 7) return `${days} day${days === 1 ? '' : 's'}`;
  if (days < 30) return `${days} days`;
  return `${months} month${months === 1 ? '' : 's'}`;
}

/** Short locale date, e.g. "Jan 2, 2026" */
function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric',
  });
}

// ─── Rank Badge ───────────────────────────────────────────────────────────────

const RankBadge: React.FC<{ rank: string; size?: 'sm' | 'md' }> = ({ rank, size = 'md' }) => {
  const color = RANK_COLOR[rank] ?? C.muted;
  const fs = size === 'sm' ? 11 : 13;
  const px = size === 'sm' ? 8 : 10;
  const py = size === 'sm' ? 3 : 5;
  return (
    <View style={[styles.badge, { backgroundColor: color + '22', borderColor: color, paddingHorizontal: px, paddingVertical: py }]}>
      <Text style={[styles.badgeText, { color, fontSize: fs }]}>{rank}</Text>
    </View>
  );
};

// ─── Progress Bar ─────────────────────────────────────────────────────────────

const ProgressBar: React.FC<{ done: number; total: number }> = ({ done, total }) => {
  const pct = total === 0 ? 0 : done / total;
  return (
    <View style={styles.progressTrack}>
      <View style={[styles.progressFill, { width: `${pct * 100}%` as any }]} />
    </View>
  );
};

// ─── TAB 1: Log Screen ────────────────────────────────────────────────────────

interface LogScreenProps {
  onSaved: (slip: Omikuji) => void;
}

const LogScreen: React.FC<LogScreenProps> = ({ onSaved }) => {
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [shrineName, setShrineName] = useState('');
  const [rank, setRank] = useState<string>('Daikichi');
  const [showRankPicker, setShowRankPicker] = useState(false);
  const [predictions, setPredictions] = useState<string[]>(['']);
  const [saving, setSaving] = useState(false);

  const pickImage = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission needed', 'Please allow photo library access to add a slip photo.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.7,
      allowsEditing: true,
      aspect: [3, 4],
    });
    if (!result.canceled && result.assets.length > 0) {
      setImageUri(result.assets[0].uri);
    }
  };

  const addPrediction = () => {
    if (predictions.length >= 5) return;
    setPredictions((p) => [...p, '']);
  };

  const updatePrediction = (idx: number, text: string) => {
    setPredictions((p) => p.map((v, i) => (i === idx ? text : v)));
  };

  const removePrediction = (idx: number) => {
    if (predictions.length <= 1) return;
    setPredictions((p) => p.filter((_, i) => i !== idx));
  };

  const handleSave = async () => {
    if (!shrineName.trim()) {
      Alert.alert('Shrine name required', 'Please enter the shrine or temple name.');
      return;
    }
    const validPreds = predictions.filter((p) => p.trim().length > 0);
    if (validPreds.length === 0) {
      Alert.alert('Add a prediction', 'Please enter at least one prediction.');
      return;
    }

    setSaving(true);
    const slip: Omikuji = {
      id: uid(),
      shrineName: shrineName.trim(),
      fortuneRank: rank,
      dateDrawn: new Date().toISOString(),
      imageUri,
      predictions: validPreds.map((text) => ({
        id: uid(),
        text: text.trim(),
        isCompleted: false,
      })),
    };

    const existing = await loadSlips();
    await saveSlips([slip, ...existing]);
    setSaving(false);
    onSaved(slip);

    // reset form
    setImageUri(null);
    setShrineName('');
    setRank('Daikichi');
    setPredictions(['']);
  };

  const selectedRankInfo = FORTUNE_RANKS.find((r) => r.value === rank)!;

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={styles.screenBg}
        contentContainerStyle={styles.logScroll}
        keyboardShouldPersistTaps="handled"
      >
        {/* Header */}
        <Text style={styles.screenTitle}>New Omikuji</Text>
        <Text style={styles.screenSub}>Record your fortune slip</Text>

        {/* Image picker */}
        <TouchableOpacity style={styles.imageBox} onPress={pickImage} activeOpacity={0.8}>
          {imageUri ? (
            <Image source={{ uri: imageUri }} style={styles.imagePreview} resizeMode="cover" />
          ) : (
            <View style={styles.imagePlaceholder}>
              <Ionicons name="camera-outline" size={36} color={C.tabInact} />
              <Text style={styles.imagePlaceholderText}>Tap to add slip photo</Text>
            </View>
          )}
        </TouchableOpacity>

        {/* Shrine Name */}
        <Text style={styles.label}>Shrine / Temple Name <Text style={{ color: C.accent }}>*</Text></Text>
        <TextInput
          style={styles.input}
          value={shrineName}
          onChangeText={setShrineName}
          placeholder="e.g. Meiji Jingu"
          placeholderTextColor={C.muted}
        />

        {/* Fortune Rank */}
        <Text style={styles.label}>Fortune Rank</Text>
        <TouchableOpacity
          style={[styles.rankSelector, { borderColor: selectedRankInfo.color }]}
          onPress={() => setShowRankPicker(true)}
          activeOpacity={0.8}
        >
          <RankBadge rank={rank} />
          <Ionicons name="chevron-down" size={18} color={C.muted} style={{ marginLeft: 'auto' }} />
        </TouchableOpacity>

        {/* Rank picker modal */}
        <Modal visible={showRankPicker} transparent animationType="fade">
          <Pressable style={styles.modalOverlay} onPress={() => setShowRankPicker(false)}>
            <View style={styles.rankPickerCard}>
              <Text style={styles.rankPickerTitle}>Select Fortune Rank</Text>
              {FORTUNE_RANKS.map((r) => (
                <TouchableOpacity
                  key={r.value}
                  style={[
                    styles.rankOption,
                    rank === r.value && { backgroundColor: r.color + '18' },
                  ]}
                  onPress={() => { setRank(r.value); setShowRankPicker(false); }}
                >
                  <View style={[styles.rankDot, { backgroundColor: r.color }]} />
                  <Text style={[styles.rankOptionText, { color: r.color }]}>{r.label}</Text>
                  {rank === r.value && <Ionicons name="checkmark" size={18} color={r.color} />}
                </TouchableOpacity>
              ))}
            </View>
          </Pressable>
        </Modal>

        {/* Predictions */}
        <View style={styles.predHeader}>
          <Text style={styles.label}>Predictions</Text>
          {predictions.length < 5 && (
            <TouchableOpacity onPress={addPrediction} style={styles.addBtn}>
              <Ionicons name="add-circle-outline" size={20} color={C.accent} />
              <Text style={styles.addBtnText}>Add</Text>
            </TouchableOpacity>
          )}
        </View>

        {predictions.map((text, idx) => (
          <View key={idx} style={styles.predRow}>
            <View style={styles.predNum}>
              <Text style={styles.predNumText}>{idx + 1}</Text>
            </View>
            <TextInput
              style={[styles.input, { flex: 1, marginBottom: 0 }]}
              value={text}
              onChangeText={(v) => updatePrediction(idx, v)}
              placeholder={`Prediction ${idx + 1}`}
              placeholderTextColor={C.muted}
            />
            {predictions.length > 1 && (
              <TouchableOpacity onPress={() => removePrediction(idx)} style={styles.removeBtn}>
                <Ionicons name="close-circle-outline" size={22} color={C.muted} />
              </TouchableOpacity>
            )}
          </View>
        ))}

        {/* Save */}
        <TouchableOpacity
          style={[styles.saveBtn, saving && { opacity: 0.6 }]}
          onPress={handleSave}
          disabled={saving}
          activeOpacity={0.8}
        >
          {saving ? (
            <ActivityIndicator color="#FFF" />
          ) : (
            <>
              <Ionicons name="bookmark-outline" size={20} color="#FFF" />
              <Text style={styles.saveBtnText}>Save Omikuji</Text>
            </>
          )}
        </TouchableOpacity>

        <View style={{ height: 40 }} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

// ─── TAB 2: My Omikuji Screen ─────────────────────────────────────────────────

interface MyScreenProps {
  slips: Omikuji[];
  onUpdate: (slips: Omikuji[]) => void;
}

const MyScreen: React.FC<MyScreenProps> = ({ slips, onUpdate }) => {
  const [selected, setSelected] = useState<Omikuji | null>(null);

  const handleToggle = async (slipId: string, predId: string) => {
    const now = new Date().toISOString();
    const next = slips.map((s) => {
      if (s.id !== slipId) return s;
      return {
        ...s,
        predictions: s.predictions.map((p) => {
          if (p.id !== predId) return p;
          const completed = !p.isCompleted;
          return { ...p, isCompleted: completed, completedAt: completed ? now : undefined };
        }),
      };
    });
    await saveSlips(next);
    onUpdate(next);
    if (selected?.id === slipId) {
      setSelected(next.find((s) => s.id === slipId) ?? null);
    }
  };

  const handleDelete = (slip: Omikuji) => {
    Alert.alert(
      'Remove slip?',
      `This will permanently remove your ${slip.shrineName} omikuji.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove', style: 'destructive',
          onPress: async () => {
            const next = slips.filter((s) => s.id !== slip.id);
            await saveSlips(next);
            onUpdate(next);
            setSelected(null);
          },
        },
      ]
    );
  };

  if (slips.length === 0) {
    return (
      <View style={[styles.screenBg, styles.empty]}>
        <Ionicons name="leaf-outline" size={52} color={C.tabInact} />
        <Text style={styles.emptyTitle}>No slips yet</Text>
        <Text style={styles.emptySub}>Draw your first omikuji and log it here.</Text>
      </View>
    );
  }

  return (
    <View style={styles.screenBg}>
      <Text style={styles.screenTitle}>My Omikuji</Text>
      <Text style={styles.screenSub}>{slips.length} slip{slips.length !== 1 ? 's' : ''} collected</Text>

      <FlatList
        data={slips}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }}
        ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
        renderItem={({ item }) => {
          const done = item.predictions.filter((p) => p.isCompleted).length;
          const total = item.predictions.length;
          return (
            <TouchableOpacity
              style={styles.slipCard}
              onPress={() => setSelected(item)}
              activeOpacity={0.85}
            >
              <View style={styles.slipCardRow}>
                {item.imageUri ? (
                  <Image source={{ uri: item.imageUri }} style={styles.slipThumb} />
                ) : (
                  <View style={[styles.slipThumb, styles.slipThumbPlaceholder]}>
                    <Ionicons name="image-outline" size={22} color={C.tabInact} />
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={styles.slipName} numberOfLines={1}>{item.shrineName}</Text>
                  <Text style={styles.slipDate}>{fmtDate(item.dateDrawn)}</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6, gap: 8 }}>
                    <RankBadge rank={item.fortuneRank} size="sm" />
                  </View>
                  <View style={{ marginTop: 8 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                      <Text style={styles.progressLabel}>Predictions</Text>
                      <Text style={styles.progressLabel}>{done}/{total} fulfilled</Text>
                    </View>
                    <ProgressBar done={done} total={total} />
                  </View>
                </View>
                <Ionicons name="chevron-forward" size={18} color={C.tabInact} style={{ marginLeft: 8 }} />
              </View>
            </TouchableOpacity>
          );
        }}
      />

      {/* Detail Modal */}
      <Modal visible={!!selected} animationType="slide" transparent>
        <View style={styles.detailOverlay}>
          <View style={styles.detailSheet}>
            {selected && (
              <>
                {/* Header */}
                <View style={styles.detailHeader}>
                  <Text style={styles.detailTitle} numberOfLines={1}>{selected.shrineName}</Text>
                  <TouchableOpacity onPress={() => setSelected(null)} style={styles.closeBtn}>
                    <Ionicons name="close" size={22} color={C.text} />
                  </TouchableOpacity>
                </View>

                <ScrollView showsVerticalScrollIndicator={false}>
                  {/* Image */}
                  {selected.imageUri ? (
                    <Image source={{ uri: selected.imageUri }} style={styles.detailImage} resizeMode="cover" />
                  ) : (
                    <View style={styles.detailImagePlaceholder}>
                      <Ionicons name="image-outline" size={44} color={C.tabInact} />
                      <Text style={{ color: C.muted, fontSize: 13, marginTop: 6 }}>No photo</Text>
                    </View>
                  )}

                  {/* Meta */}
                  <View style={styles.detailMeta}>
                    <RankBadge rank={selected.fortuneRank} />
                    <Text style={styles.detailDate}>{fmtDate(selected.dateDrawn)}</Text>
                  </View>

                  {/* Predictions checklist */}
                  <Text style={styles.detailSection}>Predictions</Text>
                  {selected.predictions.map((pred) => (
                    <TouchableOpacity
                      key={pred.id}
                      style={styles.predCheck}
                      onPress={() => handleToggle(selected.id, pred.id)}
                      activeOpacity={0.7}
                    >
                      <View style={[styles.checkbox, pred.isCompleted && styles.checkboxDone]}>
                        {pred.isCompleted && <Ionicons name="checkmark" size={14} color="#FFF" />}
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.predText, pred.isCompleted && styles.predTextDone]}>
                          {pred.text}
                        </Text>
                        {pred.isCompleted && pred.completedAt && (
                          <Text style={styles.fulfilledIn}>
                            ✨ Fulfilled in {elapsed(selected.dateDrawn, pred.completedAt)}
                          </Text>
                        )}
                      </View>
                    </TouchableOpacity>
                  ))}

                  {/* Delete */}
                  <TouchableOpacity
                    style={styles.deleteBtn}
                    onPress={() => handleDelete(selected)}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="trash-outline" size={16} color={C.accent} />
                    <Text style={styles.deleteBtnText}>Remove this slip</Text>
                  </TouchableOpacity>

                  <View style={{ height: 32 }} />
                </ScrollView>
              </>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
};

// ─── TAB 3: Checklist Screen ──────────────────────────────────────────────────

interface ChecklistItem {
  predId: string;
  slipId: string;
  shrineName: string;
  dateDrawn: string;
  fortuneRank: string;
  text: string;
  isCompleted: boolean;
  completedAt?: string;
}

interface ChecklistScreenProps {
  slips: Omikuji[];
  onUpdate: (slips: Omikuji[]) => void;
}

type CheckFilter = 'all' | 'pending' | 'fulfilled';

const ChecklistScreen: React.FC<ChecklistScreenProps> = ({ slips, onUpdate }) => {
  const [filter, setFilter] = useState<CheckFilter>('all');

  // Flatten all predictions across slips
  const allItems: ChecklistItem[] = slips.flatMap((s) =>
    s.predictions.map((p) => ({
      predId: p.id,
      slipId: s.id,
      shrineName: s.shrineName,
      dateDrawn: s.dateDrawn,
      fortuneRank: s.fortuneRank,
      text: p.text,
      isCompleted: p.isCompleted,
      completedAt: p.completedAt,
    }))
  );

  const filtered = allItems.filter((item) => {
    if (filter === 'pending') return !item.isCompleted;
    if (filter === 'fulfilled') return item.isCompleted;
    return true;
  });

  const handleToggle = async (slipId: string, predId: string) => {
    const now = new Date().toISOString();
    const next = slips.map((s) => {
      if (s.id !== slipId) return s;
      return {
        ...s,
        predictions: s.predictions.map((p) => {
          if (p.id !== predId) return p;
          const completed = !p.isCompleted;
          return { ...p, isCompleted: completed, completedAt: completed ? now : undefined };
        }),
      };
    });
    await saveSlips(next);
    onUpdate(next);
  };

  const pendingCount = allItems.filter((i) => !i.isCompleted).length;
  const fulfilledCount = allItems.filter((i) => i.isCompleted).length;

  if (allItems.length === 0) {
    return (
      <View style={[styles.screenBg, styles.empty]}>
        <Ionicons name="checkbox-outline" size={52} color={C.tabInact} />
        <Text style={styles.emptyTitle}>No predictions yet</Text>
        <Text style={styles.emptySub}>Log an omikuji slip to see its predictions here.</Text>
      </View>
    );
  }

  return (
    <View style={styles.screenBg}>
      <Text style={styles.screenTitle}>All Predictions</Text>
      <Text style={styles.screenSub}>
        {pendingCount} waiting · {fulfilledCount} fulfilled
      </Text>

      {/* Filter tabs */}
      <View style={styles.filterRow}>
        {(['all', 'pending', 'fulfilled'] as CheckFilter[]).map((f) => (
          <TouchableOpacity
            key={f}
            style={[styles.filterBtn, filter === f && styles.filterBtnActive]}
            onPress={() => setFilter(f)}
          >
            <Text style={[styles.filterBtnText, filter === f && styles.filterBtnTextActive]}>
              {f === 'all' ? 'All' : f === 'pending' ? 'Pending' : 'Fulfilled'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.predId}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }}
        ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
        renderItem={({ item }) => (
          <TouchableOpacity
            style={styles.checkCard}
            onPress={() => handleToggle(item.slipId, item.predId)}
            activeOpacity={0.8}
          >
            <View style={[styles.checkbox, item.isCompleted && styles.checkboxDone]}>
              {item.isCompleted && <Ionicons name="checkmark" size={14} color="#FFF" />}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.predText, item.isCompleted && styles.predTextDone]}>
                {item.text}
              </Text>
              <View style={styles.checkMeta}>
                <Text style={styles.checkMetaText}>{item.shrineName}</Text>
                <Text style={styles.checkMetaDot}>·</Text>
                <Text style={styles.checkMetaText}>{fmtDate(item.dateDrawn)}</Text>
                <Text style={styles.checkMetaDot}>·</Text>
                <RankBadge rank={item.fortuneRank} size="sm" />
              </View>
              {item.isCompleted && item.completedAt && (
                <Text style={styles.fulfilledIn}>
                  ✨ Fulfilled in {elapsed(item.dateDrawn, item.completedAt)}
                </Text>
              )}
            </View>
          </TouchableOpacity>
        )}
        ListEmptyComponent={
          <View style={styles.filterEmpty}>
            <Text style={styles.filterEmptyText}>
              {filter === 'pending' ? 'All predictions fulfilled! 🎉' : 'No fulfilled predictions yet.'}
            </Text>
          </View>
        }
      />
    </View>
  );
};

// ─── Bottom Tab Bar ───────────────────────────────────────────────────────────

interface TabBarProps {
  active: TabName;
  onChange: (tab: TabName) => void;
}

const TAB_CONFIG: { name: TabName; label: string; icon: string; activeIcon: string }[] = [
  { name: 'log', label: 'Log', icon: 'add-circle-outline', activeIcon: 'add-circle' },
  { name: 'my', label: 'My Slips', icon: 'albums-outline', activeIcon: 'albums' },
  { name: 'check', label: 'Checklist', icon: 'checkbox-outline', activeIcon: 'checkbox' },
];

const TabBar: React.FC<TabBarProps> = ({ active, onChange }) => (
  <View style={styles.tabBar}>
    {TAB_CONFIG.map((tab) => {
      const isActive = active === tab.name;
      return (
        <TouchableOpacity
          key={tab.name}
          style={styles.tabItem}
          onPress={() => onChange(tab.name)}
          activeOpacity={0.7}
        >
          <Ionicons
            name={(isActive ? tab.activeIcon : tab.icon) as any}
            size={24}
            color={isActive ? C.tabActive : C.tabInact}
          />
          <Text style={[styles.tabLabel, isActive && styles.tabLabelActive]}>
            {tab.label}
          </Text>
        </TouchableOpacity>
      );
    })}
  </View>
);

// ─── App Root ─────────────────────────────────────────────────────────────────

export default function App() {
  const [slips, setSlips] = useState<Omikuji[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<TabName>('log');

  // Fade animation for tab transitions
  const fadeAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    loadSlips().then((data) => { setSlips(data); setLoading(false); });
  }, []);

  const switchTab = useCallback((tab: TabName) => {
    Animated.sequence([
      Animated.timing(fadeAnim, { toValue: 0, duration: 80, useNativeDriver: true }),
      Animated.timing(fadeAnim, { toValue: 1, duration: 150, useNativeDriver: true }),
    ]).start();
    setActiveTab(tab);
  }, [fadeAnim]);

  const handleSaved = useCallback((slip: Omikuji) => {
    setSlips((prev) => [slip, ...prev]);
    switchTab('my');
  }, [switchTab]);

  const handleUpdate = useCallback((next: Omikuji[]) => {
    setSlips(next);
  }, []);

  if (loading) {
    return (
      <View style={[styles.screenBg, { flex: 1, justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color={C.accent} />
        <Text style={{ marginTop: 12, color: C.muted, fontSize: 14 }}>Loading your slips…</Text>
      </View>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
      {/* App bar */}
      <View style={styles.appBar}>
        <Text style={styles.appBarTitle}>御神籤</Text>
        <Text style={styles.appBarSub}>Omikuji Tracker</Text>
      </View>

      {/* Screen content */}
      <Animated.View style={{ flex: 1, opacity: fadeAnim }}>
        {activeTab === 'log' && <LogScreen onSaved={handleSaved} />}
        {activeTab === 'my' && <MyScreen slips={slips} onUpdate={handleUpdate} />}
        {activeTab === 'check' && <ChecklistScreen slips={slips} onUpdate={handleUpdate} />}
      </Animated.View>

      {/* Bottom tab bar */}
      <TabBar active={activeTab} onChange={switchTab} />
    </SafeAreaView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  // ── Layout
  screenBg: {
    flex: 1,
    backgroundColor: C.bg,
  },
  logScroll: {
    paddingHorizontal: 20,
    paddingTop: 8,
  },
  empty: {
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 40,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: C.text,
    marginTop: 16,
  },
  emptySub: {
    fontSize: 14,
    color: C.muted,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 20,
  },

  // ── App bar
  appBar: {
    backgroundColor: C.bg,
    paddingHorizontal: 20,
    paddingTop: 4,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  appBarTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: C.accent,
    letterSpacing: 1,
  },
  appBarSub: {
    fontSize: 13,
    color: C.muted,
    letterSpacing: 0.5,
  },

  // ── Screen headings
  screenTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: C.text,
    marginTop: 16,
    marginBottom: 2,
    paddingHorizontal: 20,
  },
  screenSub: {
    fontSize: 13,
    color: C.muted,
    marginBottom: 16,
    paddingHorizontal: 20,
  },

  // ── Image picker
  imageBox: {
    borderRadius: 14,
    overflow: 'hidden',
    marginBottom: 20,
    backgroundColor: C.card,
    borderWidth: 1.5,
    borderColor: C.border,
    borderStyle: 'dashed',
  },
  imagePreview: {
    width: '100%',
    height: 200,
  },
  imagePlaceholder: {
    height: 160,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  imagePlaceholderText: {
    color: C.muted,
    fontSize: 14,
  },

  // ── Form
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: C.text,
    marginBottom: 6,
    letterSpacing: 0.3,
  },
  input: {
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: Platform.OS === 'ios' ? 13 : 10,
    fontSize: 15,
    color: C.text,
    marginBottom: 16,
  },
  rankSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.card,
    borderWidth: 1.5,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 20,
  },

  // ── Rank picker modal
  modalOverlay: {
    flex: 1,
    backgroundColor: '#00000040',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  rankPickerCard: {
    backgroundColor: C.card,
    borderRadius: 18,
    width: '100%',
    overflow: 'hidden',
    paddingVertical: 8,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  rankPickerTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: C.muted,
    textAlign: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
    marginBottom: 4,
    letterSpacing: 0.5,
  },
  rankOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 13,
    gap: 12,
  },
  rankDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  rankOptionText: {
    fontSize: 15,
    fontWeight: '500',
    flex: 1,
  },

  // ── Badge
  badge: {
    borderRadius: 6,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  badgeText: {
    fontWeight: '700',
    letterSpacing: 0.3,
  },

  // ── Prediction inputs
  predHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 'auto',
    gap: 4,
    paddingVertical: 2,
    paddingHorizontal: 6,
  },
  addBtnText: {
    color: C.accent,
    fontSize: 14,
    fontWeight: '600',
  },
  predRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  predNum: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: C.accentSoft,
    justifyContent: 'center',
    alignItems: 'center',
  },
  predNumText: {
    color: C.accent,
    fontWeight: '700',
    fontSize: 13,
  },
  removeBtn: {
    padding: 4,
  },

  // ── Save button
  saveBtn: {
    backgroundColor: C.accent,
    borderRadius: 14,
    paddingVertical: 16,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
    shadowColor: C.accent,
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  saveBtnText: {
    color: '#FFF',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.5,
  },

  // ── Slip card (My screen)
  slipCard: {
    backgroundColor: C.card,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: C.border,
    shadowColor: C.shadow,
    shadowOpacity: 1,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  slipCardRow: {
    flexDirection: 'row',
    gap: 14,
    alignItems: 'flex-start',
  },
  slipThumb: {
    width: 68,
    height: 90,
    borderRadius: 8,
  },
  slipThumbPlaceholder: {
    backgroundColor: C.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  slipName: {
    fontSize: 16,
    fontWeight: '700',
    color: C.text,
  },
  slipDate: {
    fontSize: 12,
    color: C.muted,
    marginTop: 2,
  },

  // ── Progress bar
  progressTrack: {
    height: 5,
    backgroundColor: C.border,
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: C.accent,
    borderRadius: 3,
  },
  progressLabel: {
    fontSize: 11,
    color: C.muted,
  },

  // ── Detail modal
  detailOverlay: {
    flex: 1,
    backgroundColor: '#00000050',
    justifyContent: 'flex-end',
  },
  detailSheet: {
    backgroundColor: C.bg,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '90%',
    paddingTop: 16,
    paddingHorizontal: 20,
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  detailTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: C.text,
    flex: 1,
  },
  closeBtn: {
    padding: 4,
  },
  detailImage: {
    width: '100%',
    height: 220,
    borderRadius: 14,
    marginBottom: 14,
    backgroundColor: C.border,
  },
  detailImagePlaceholder: {
    width: '100%',
    height: 140,
    borderRadius: 14,
    backgroundColor: C.border,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
  },
  detailMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 18,
  },
  detailDate: {
    fontSize: 13,
    color: C.muted,
  },
  detailSection: {
    fontSize: 13,
    fontWeight: '700',
    color: C.muted,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: 10,
  },

  // ── Prediction checklist
  predCheck: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: C.border,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 1,
  },
  checkboxDone: {
    backgroundColor: C.accent,
    borderColor: C.accent,
  },
  predText: {
    fontSize: 15,
    color: C.text,
    lineHeight: 21,
  },
  predTextDone: {
    color: C.muted,
    textDecorationLine: 'line-through',
  },
  fulfilledIn: {
    fontSize: 12,
    color: '#B7950B',
    marginTop: 4,
    fontStyle: 'italic',
  },

  // ── Delete button
  deleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 24,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: C.accent + '50',
    backgroundColor: C.accentSoft,
  },
  deleteBtnText: {
    color: C.accent,
    fontSize: 14,
    fontWeight: '600',
  },

  // ── Checklist screen
  filterRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    gap: 8,
    marginBottom: 14,
  },
  filterBtn: {
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.border,
  },
  filterBtnActive: {
    backgroundColor: C.accent,
    borderColor: C.accent,
  },
  filterBtnText: {
    fontSize: 13,
    color: C.muted,
    fontWeight: '600',
  },
  filterBtnTextActive: {
    color: '#FFF',
  },
  checkCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    backgroundColor: C.card,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: C.border,
  },
  checkMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 5,
    flexWrap: 'wrap',
  },
  checkMetaText: {
    fontSize: 11,
    color: C.muted,
  },
  checkMetaDot: {
    fontSize: 11,
    color: C.tabInact,
  },
  filterEmpty: {
    paddingVertical: 40,
    alignItems: 'center',
  },
  filterEmptyText: {
    color: C.muted,
    fontSize: 15,
  },

  // ── Tab bar
  tabBar: {
    flexDirection: 'row',
    backgroundColor: C.card,
    borderTopWidth: 1,
    borderTopColor: C.border,
    paddingBottom: Platform.OS === 'ios' ? 16 : 6,
    paddingTop: 8,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    gap: 3,
  },
  tabLabel: {
    fontSize: 10,
    color: C.tabInact,
    fontWeight: '500',
    letterSpacing: 0.2,
  },
  tabLabelActive: {
    color: C.tabActive,
    fontWeight: '700',
  },
});
