

export interface PaymentRequiredErrorAllOfDetails { 
  kind: PaymentRequiredErrorAllOfDetailsKind;
  key: string;
  current?: number;
  max?: number;
  requiredPlan: PaymentRequiredErrorAllOfDetailsRequiredPlan;
}
  export enum PaymentRequiredErrorAllOfDetailsKind {
    Feature = 'feature',
    Limit = 'limit'
  };
  export enum PaymentRequiredErrorAllOfDetailsRequiredPlan {
    Plus = 'plus',
    Pro = 'pro'
  };



