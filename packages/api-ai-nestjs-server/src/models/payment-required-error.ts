import { PaymentRequiredErrorAllOfDetails } from './payment-required-error-all-of-details';


/**
 * Error for a request blocked by the workspace plan. `code` is one of: - `featureNotInPlan` (details.kind=feature): the feature is not included in the plan - `planLimitExceeded` (details.kind=limit): the plan\'s usage limit has been reached 
 */
export interface PaymentRequiredError { 
  /**
   * Error code
   */
  code: string;
  /**
   * Human-readable error message
   */
  message: string;
  /**
   * URL with more information about the error
   */
  more_info?: string;
  details?: PaymentRequiredErrorAllOfDetails;
}

