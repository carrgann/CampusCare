import type { HealthProfile } from '../components/HealthProfile';
import { DEFAULT_HEALTH_PROFILE } from '../components/HealthProfile';

export type DemoPersona = {
  id: string;
  name: string;
  subtitle: string;
  avatar: string;
  suggestedQuestions: string[];
  profile: HealthProfile;
};

export const DEMO_PERSONAS: DemoPersona[] = [
  {
    id: 'alex',
    name: 'Alex Chen',
    subtitle: 'Overloaded STEM student · anxiety · dorm',
    avatar: '📚',
    suggestedQuestions: [
      "I've been having really bad headaches for the past week",
      "I can't sleep and feel constantly overwhelmed",
    ],
    profile: {
      vitals: {
        age: '21',
        sex: 'female',
        sex_custom: '',
        height_in: '64',
        weight_lbs: '130',
      },
      campus_load: {
        credit_hours: '18',
        stem_credit_hours: '12',
        work_hours_per_week: '15',
        extracurricular_hours_per_week: '5',
        living_situation: 'dorm',
      },
      clinical_history: {
        chronic_conditions: ['Anxiety'],
        custom_conditions: [],
        current_medications: 'Sertraline 50mg daily',
        allergies: [],
        custom_allergies: [],
        recent_vaccines: ['Flu (this season)', 'COVID-19 (up to date)'],
        custom_vaccines: [],
        vaccine_dates: {},
      },
      family_history: {
        heart_disease: false,
        diabetes: false,
        hypertension: false,
        stroke: false,
        cancer: false,
        mental_illness: true,
        autoimmune: false,
        asthma_or_allergies: false,
        custom: [],
      },
      substance_use: {
        ...DEFAULT_HEALTH_PROFILE.substance_use,
        alcohol_frequency: 'monthly',
        alcohol_amount: '2–3 drinks',
      },
      sexual_health: DEFAULT_HEALTH_PROFILE.sexual_health,
    },
  },
  {
    id: 'jordan',
    name: 'Jordan Reyes',
    subtitle: 'Asthma · Greek house · respiratory risk',
    avatar: '🏠',
    suggestedQuestions: [
      "I've had a cough for 3 days and it's getting harder to breathe",
      'A few people in my house have been sick — I think I\'m coming down with something',
    ],
    profile: {
      vitals: {
        age: '20',
        sex: 'male',
        sex_custom: '',
        height_in: '70',
        weight_lbs: '165',
      },
      campus_load: {
        credit_hours: '15',
        stem_credit_hours: '6',
        work_hours_per_week: '0',
        extracurricular_hours_per_week: '8',
        living_situation: 'greek_house',
      },
      clinical_history: {
        chronic_conditions: ['Asthma'],
        custom_conditions: [],
        current_medications: 'Albuterol inhaler as needed',
        allergies: ['Penicillin'],
        custom_allergies: [],
        recent_vaccines: ['Flu (this season)', 'COVID-19 (up to date)', 'Meningococcal (MenACWY)'],
        custom_vaccines: [],
        vaccine_dates: {},
      },
      family_history: {
        heart_disease: false,
        diabetes: false,
        hypertension: false,
        stroke: false,
        cancer: false,
        mental_illness: false,
        autoimmune: false,
        asthma_or_allergies: true,
        custom: [],
      },
      substance_use: {
        ...DEFAULT_HEALTH_PROFILE.substance_use,
        alcohol_frequency: 'weekly',
        alcohol_amount: '4–5 drinks',
        alcohol_last_use: 'last weekend',
      },
      sexual_health: DEFAULT_HEALTH_PROFILE.sexual_health,
    },
  },
  {
    id: 'morgan',
    name: 'Morgan Taylor',
    subtitle: 'Hypertension · cardiac family history · NSAIDs allergy',
    avatar: '❤️',
    suggestedQuestions: [
      "I've been having chest tightness and palpitations during my work shift",
      'I have a really bad headache that came on suddenly',
    ],
    profile: {
      vitals: {
        age: '23',
        sex: 'female',
        sex_custom: '',
        height_in: '66',
        weight_lbs: '145',
      },
      campus_load: {
        credit_hours: '12',
        stem_credit_hours: '4',
        work_hours_per_week: '20',
        extracurricular_hours_per_week: '0',
        living_situation: 'off_campus',
      },
      clinical_history: {
        chronic_conditions: ['Hypertension'],
        custom_conditions: [],
        current_medications: 'Lisinopril 10mg daily',
        allergies: ['NSAIDs / Ibuprofen'],
        custom_allergies: [],
        recent_vaccines: ['Flu (this season)', 'COVID-19 (up to date)'],
        custom_vaccines: [],
        vaccine_dates: {},
      },
      family_history: {
        heart_disease: true,
        diabetes: false,
        hypertension: true,
        stroke: true,
        cancer: false,
        mental_illness: false,
        autoimmune: false,
        asthma_or_allergies: false,
        custom: [],
      },
      substance_use: DEFAULT_HEALTH_PROFILE.substance_use,
      sexual_health: DEFAULT_HEALTH_PROFILE.sexual_health,
    },
  },
];
