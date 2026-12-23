import * as ImagePicker from 'expo-image-picker';
import { Alert, Linking } from 'react-native';

export async function takeFullPhoto(): Promise<string | null> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) {
    Alert.alert('Camera access needed', 'Allow camera access to scan your receipt.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Open settings', onPress: () => void Linking.openSettings() },
    ]);
    return null;
  }
  const result = await ImagePicker.launchCameraAsync({
    mediaTypes: ['images'], quality: 1, allowsEditing: false,
  });
  return result.canceled ? null : result.assets[0]?.uri ?? null;
}
