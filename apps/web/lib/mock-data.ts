// Mock data for Trimly dashboard UI

export const mockUser = {
  email: 'raghav@trimly.io',
  apiKey: 'trml_ak_7f2a9b3c1d4e5f6g7h8i9j0k',
  name: 'Raghav',
  plan: 'Pro',
  avatar: null,
}

export const mockStats = {
  totalLinks: 1_248,
  totalClicks: 847_392,
  clicksToday: 12_847,
  activeLinks: 1_031,
  expiredLinks: 217,
}

export const mockLinks = [
  {
    id: '1',
    shortCode: 'xA7k2m',
    longUrl: 'https://github.com/raghavsingla/trimly-distributed-url-shortener',
    clicks: 4_821,
    createdAt: '2024-03-15T08:23:00Z',
    expiresAt: '2025-03-15T08:23:00Z',
    isActive: true,
  },
  {
    id: '2',
    shortCode: 'bD3pQr',
    longUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    clicks: 89_312,
    createdAt: '2024-03-12T14:00:00Z',
    expiresAt: null,
    isActive: true,
  },
  {
    id: '3',
    shortCode: 'mN9sTv',
    longUrl: 'https://docs.google.com/presentation/d/1abc123/edit?usp=sharing-demo-link-for-ui',
    clicks: 1_234,
    createdAt: '2024-03-10T10:45:00Z',
    expiresAt: '2024-04-10T10:45:00Z',
    isActive: false,
  },
  {
    id: '4',
    shortCode: 'kP5wYz',
    longUrl: 'https://medium.com/@dev/building-a-distributed-url-shortener-with-nodejs',
    clicks: 7_692,
    createdAt: '2024-03-08T16:30:00Z',
    expiresAt: '2025-06-01T00:00:00Z',
    isActive: true,
  },
  {
    id: '5',
    shortCode: 'hJ2cFg',
    longUrl: 'https://vercel.com/dashboard/deployments/latest-production-deployment',
    clicks: 342,
    createdAt: '2024-03-05T09:00:00Z',
    expiresAt: null,
    isActive: true,
  },
  {
    id: '6',
    shortCode: 'qR8nUx',
    longUrl: 'https://stripe.com/docs/payments/checkout/customization#payment-links',
    clicks: 2_891,
    createdAt: '2024-03-01T12:15:00Z',
    expiresAt: '2024-12-31T23:59:59Z',
    isActive: true,
  },
  {
    id: '7',
    shortCode: 'eV4iLm',
    longUrl: 'https://aws.amazon.com/architecture/reference-architecture-diagrams/?achp_navlib6',
    clicks: 18_492,
    createdAt: '2024-02-28T07:00:00Z',
    expiresAt: null,
    isActive: true,
  },
  {
    id: '8',
    shortCode: 'tW6oAb',
    longUrl: 'https://kafka.apache.org/documentation/streams/',
    clicks: 5_043,
    createdAt: '2024-02-20T11:30:00Z',
    expiresAt: '2024-08-20T11:30:00Z',
    isActive: false,
  },
]

export const mockClickActivity = [
  { time: '10 min ago', url: 'trimly.io/xA7k2m', country: 'US', device: 'Mobile', referrer: 'twitter.com' },
  { time: '12 min ago', url: 'trimly.io/bD3pQr', country: 'IN', device: 'Desktop', referrer: 'direct' },
  { time: '18 min ago', url: 'trimly.io/kP5wYz', country: 'DE', device: 'Desktop', referrer: 'google.com' },
  { time: '25 min ago', url: 'trimly.io/hJ2cFg', country: 'BR', device: 'Mobile', referrer: 'linkedin.com' },
  { time: '31 min ago', url: 'trimly.io/qR8nUx', country: 'GB', device: 'Tablet', referrer: 'reddit.com' },
  { time: '45 min ago', url: 'trimly.io/eV4iLm', country: 'JP', device: 'Mobile', referrer: 'youtube.com' },
]

export const mockClicksOverTime = [
  { date: 'Mar 1',  clicks: 3200 },
  { date: 'Mar 3',  clicks: 4100 },
  { date: 'Mar 5',  clicks: 3800 },
  { date: 'Mar 7',  clicks: 5200 },
  { date: 'Mar 9',  clicks: 6100 },
  { date: 'Mar 11', clicks: 5800 },
  { date: 'Mar 13', clicks: 7200 },
  { date: 'Mar 15', clicks: 8400 },
  { date: 'Mar 17', clicks: 9100 },
  { date: 'Mar 19', clicks: 7800 },
  { date: 'Mar 21', clicks: 10200 },
  { date: 'Mar 23', clicks: 11400 },
  { date: 'Mar 25', clicks: 10800 },
  { date: 'Mar 27', clicks: 12100 },
  { date: 'Mar 29', clicks: 12847 },
]

export const mockTopReferrers = [
  { name: 'google.com', clicks: 28_412, percentage: 33.5 },
  { name: 'twitter.com', clicks: 18_901, percentage: 22.3 },
  { name: 'linkedin.com', clicks: 14_234, percentage: 16.8 },
  { name: 'direct', clicks: 11_892, percentage: 14.0 },
  { name: 'reddit.com', clicks: 7_341, percentage: 8.7 },
  { name: 'youtube.com', clicks: 3_908, percentage: 4.6 },
]

export const mockTopCountries = [
  { country: 'United States', code: 'US', clicks: 34_201, percentage: 40.4 },
  { country: 'India', code: 'IN', clicks: 18_493, percentage: 21.8 },
  { country: 'Germany', code: 'DE', clicks: 9_023, percentage: 10.7 },
  { country: 'Brazil', code: 'BR', clicks: 7_812, percentage: 9.2 },
  { country: 'United Kingdom', code: 'GB', clicks: 6_218, percentage: 7.3 },
  { country: 'Japan', code: 'JP', clicks: 3_941, percentage: 4.7 },
]

export const mockDeviceBreakdown = [
  { device: 'Desktop', value: 48, color: '#3b82f6' },
  { device: 'Mobile', value: 41, color: '#6366f1' },
  { device: 'Tablet', value: 11, color: '#06b6d4' },
]

export const mockHealthStatuses = [
  { service: 'API Service', status: 'healthy' as const, latency: '12ms', uptime: '99.98%', lastCheck: '5s ago' },
  { service: 'Redirect Service', status: 'healthy' as const, latency: '8ms', uptime: '99.99%', lastCheck: '5s ago' },
  { service: 'PostgreSQL', status: 'healthy' as const, latency: '3ms', uptime: '100%', lastCheck: '5s ago' },
  { service: 'Redis Cache', status: 'healthy' as const, latency: '1ms', uptime: '100%', lastCheck: '5s ago' },
  { service: 'Kafka Queue', status: 'degraded' as const, latency: '45ms', uptime: '98.2%', lastCheck: '5s ago' },
  { service: 'Analytics Service', status: 'healthy' as const, latency: '18ms', uptime: '99.95%', lastCheck: '5s ago' },
  { service: 'ID Generator', status: 'healthy' as const, latency: '2ms', uptime: '100%', lastCheck: '5s ago' },
  { service: 'CDN', status: 'healthy' as const, latency: '6ms', uptime: '99.97%', lastCheck: '5s ago' },
]

export const mockNotifications = [
  { id: '1', title: 'Kafka latency spike', message: 'Queue processing latency above threshold (45ms)', time: '2 min ago', type: 'warning' as const, read: false },
  { id: '2', title: 'Links milestone', message: 'Your link bD3pQr just hit 89,000 clicks!', time: '1 hr ago', type: 'success' as const, read: false },
  { id: '3', title: 'Link expired', message: 'Short link mN9sTv has expired', time: '3 hr ago', type: 'info' as const, read: true },
  { id: '4', title: 'Rate limit warning', message: 'IP 192.168.1.105 was rate-limited', time: '5 hr ago', type: 'warning' as const, read: true },
]
