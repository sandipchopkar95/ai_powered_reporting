/**
 * playwright-ai-reporting
 *
 * Default export: the Playwright reporter, so it can be used as
 *   reporter: [['playwright-ai-reporting', { ...options }]]
 */
import { AIReportingReporter } from './reporter/AIReportingReporter';

export default AIReportingReporter;
export { AIReportingReporter };

// Configuration
export type { AIReportingOptions, EvidenceOptions, EmbedOptions, BuiltInProvider } from './config/options';
export { resolveOptions, DEFAULT_MODELS } from './config/options';

// Test-side context API (optional)
export { addFailureContext, readFailureContext, CONTEXT_ANNOTATION } from './context/FailureContext';

// Models
export type * from './models/FailureModels';
export type * from './models/ReportingModels';
export { FAILURE_CATEGORIES, UNDETERMINED_TEXT } from './models/ReportingModels';

// Providers (extensibility)
export type { AIProvider, AIAnalysisRequest, AIAnalysisResponse, AIImageInput, ProviderConfig, ProviderFactory } from './analyzer/providers/AIProvider';
export { ProviderError } from './analyzer/providers/AIProvider';
export { registerProvider } from './analyzer/providers/registry';
export { MockProvider, type MockProviderOptions } from './analyzer/providers/MockProvider';

// Custom reporter integration
export { getAIAnalysis, getAIAnalysisByKey, getAIReport, onAIAnalysisReady, loadAIReport } from './integrations/custom/api';
export { renderAnalysisText, renderAnalysisHtmlDocument, renderAnalysisFragment } from './generators/render';
export { anchorFor } from './generators/HTMLReport';
export { resultKey } from './core/RetryResolver';

// Reporting-Labs helper
export { aiReportSection } from './integrations/reporting-labs';
