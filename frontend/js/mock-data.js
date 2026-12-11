/**
 * Reference Benchmarks & Gamification Definitions
 * Synthetic demo histories, sample activities, and demo leaderboard peers have been removed;
 * all activity timelines, user profiles, and leaderboard rankings come from SQLite and the trained ML dataset.
 */

const MockData = {
  // Global and national reference standards (kg CO2e per person per day)
  benchmarks: {
    globalParisTarget: 4.1,   // Target for 1.5°C Paris Agreement limit
    nationalAverage: 9.8,     // National average daily CO2e benchmark
    highEmitterThreshold: 14.5
  },

  // Empty defaults (no synthetic demo logs or fake peers)
  history14Days: [],
  recentActivities: [],

  // Milestone rule definitions (evaluated dynamically against real user activity data)
  badges: [
    {
      id: 'badge-1',
      title: 'Green Commuter',
      icon: '🚇',
      description: 'Log public transit, metro, or bicycle commutes',
      category: 'transport'
    },
    {
      id: 'badge-2',
      title: 'Energy Guardian',
      icon: '⚡',
      description: 'Keep logged electricity activities tracked cleanly',
      category: 'electricity'
    },
    {
      id: 'badge-3',
      title: 'Zero Waste Warrior',
      icon: '♻️',
      description: 'Log recycling or composting waste credits',
      category: 'waste'
    },
    {
      id: 'badge-4',
      title: 'Plant Pioneer',
      icon: '🌱',
      description: 'Log vegetarian or vegan meals',
      category: 'food'
    },
    {
      id: 'badge-5',
      title: 'Carbon Neutral Pro',
      icon: '🏆',
      description: 'Achieve Green Score ≥ 85 on logged days',
      category: 'all'
    },
    {
      id: 'badge-6',
      title: 'Consistent Tracker',
      icon: '☀️',
      description: 'Log at least 5 real activities in SQLite',
      category: 'all'
    }
  ],

  // Quantitative target challenges (computed from real activities)
  challenges: [
    {
      id: 'ch-1',
      title: 'Transit & Cycling Logs',
      category: 'transport',
      goal: 'Log 5 low-carbon metro, bus, or bicycle commutes',
      target: 5,
      unit: 'trips',
      rewardPoints: 100
    },
    {
      id: 'ch-2',
      title: 'Plant-Forward Meals',
      category: 'food',
      goal: 'Log 5 vegetarian or vegan meal entries',
      target: 5,
      unit: 'meals',
      rewardPoints: 120
    },
    {
      id: 'ch-3',
      title: 'Waste & Recycling Credits',
      category: 'waste',
      goal: 'Log 3 recycling or composting actions',
      target: 3,
      unit: 'logs',
      rewardPoints: 80
    }
  ]
};

window.MockData = MockData;
