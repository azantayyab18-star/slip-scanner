Pod::Spec.new do |s|
  s.name = 'SlipCrop'
  s.version = '1.0.0'
  s.summary = 'On-device receipt perspective correction'
  s.author = 'Slipora'
  s.license = 'Proprietary'
  s.homepage = 'https://expo.dev/accounts/azaan890/projects/receiptly'
  s.source = { :path => '.' }
  s.platforms = { :ios => '16.4' }
  s.swift_version = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
  s.frameworks = 'CoreImage', 'ImageIO', 'UIKit'
end
