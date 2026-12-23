#####
# R Analysis Common Utilities for MIMIC-IV Analysis Platform
# Shared functions: JSON I/O, base64 plot encoding, logging, data loading
#####

log_entry <- function(step, detail) {
  list(
    timestamp = format(Sys.time(), "%Y-%m-%d %H:%M:%S"),
    step = step,
    detail = detail
  )
}

read_stdin_json <- function() {
  input <- paste(readLines(file("stdin"), warn = FALSE), collapse = "\n")
  jsonlite::fromJSON(input, simplifyVector = TRUE, flatten = TRUE)
}

write_stdout_json <- function(data) {
  cat(jsonlite::toJSON(data, auto_unbox = TRUE, null = "null", digits = 4,
                       pretty = FALSE, force = TRUE))
}

ggplot_to_base64 <- function(plot_obj, width = 21, height = 17, units = "cm", dpi = 150) {
  tmp <- tempfile(fileext = ".png")
  on.exit(unlink(tmp), add = TRUE)
  ggplot2::ggsave(tmp, plot = plot_obj, width = width, height = height,
                  units = units, dpi = dpi)
  img_data <- readBin(tmp, "raw", file.info(tmp)$size)
  base64enc::base64encode(img_data)
}

base_plot_to_base64 <- function(plot_func, width = 8, height = 6, dpi = 150) {
  tmp <- tempfile(fileext = ".png")
  on.exit(unlink(tmp), add = TRUE)
  png(tmp, width = width, height = height, units = "in", res = dpi)
  tryCatch(
    plot_func(),
    finally = dev.off()
  )
  img_data <- readBin(tmp, "raw", file.info(tmp)$size)
  base64enc::base64encode(img_data)
}

load_patient_data <- function(input_data) {
  session_dir <- input_data$session_dir
  data_file <- input_data$data_file

  if (!is.null(data_file) && nchar(data_file) > 0 && file.exists(data_file)) {
    filepath <- data_file
  } else if (!is.null(session_dir) && nchar(session_dir) > 0) {
    filepath <- file.path(session_dir, "02_imputed_data.json")
    if (!file.exists(filepath)) {
      filepath <- file.path(session_dir, "02_patient_data.json")
    }
  } else {
    return(list(df = data.frame(), log = list(
      log_entry("Error", "No session_dir or data_file provided")
    )))
  }

  if (!file.exists(filepath)) {
    return(list(df = data.frame(), log = list(
      log_entry("Error", paste("Data file not found:", filepath))
    )))
  }

  df <- jsonlite::fromJSON(filepath, simplifyVector = TRUE, flatten = TRUE)
  if (is.data.frame(df) && nrow(df) > 0) {
    patient_ids <- input_data$patient_ids
    if (!is.null(patient_ids) && length(patient_ids) > 0) {
      id_set <- as.integer(patient_ids)
      if ("stay_id" %in% names(df)) {
        df <- df[df$stay_id %in% id_set, ]
      } else if ("subject_id" %in% names(df)) {
        df <- df[df$subject_id %in% id_set, ]
      }
    }
    for (col in names(df)) {
      if (!(col %in% c("stay_id", "hadm_id", "subject_id", "gender",
                        "hospital_expire_flag", "Outcome", "race_group"))) {
        df[[col]] <- suppressWarnings(as.numeric(df[[col]]))
      }
    }
  }

  list(df = df, log = list(
    log_entry("Data Load", paste("Loaded", nrow(df), "rows from", filepath))
  ))
}

find_col <- function(target, available) {
  if (target %in% available) return(target)
  target_lower <- tolower(gsub("[^a-zA-Z0-9]", "", target))
  for (col in available) {
    col_clean <- tolower(gsub("[^a-zA-Z0-9]", "", col))
    if (col_clean == target_lower) return(col)
  }
  for (col in available) {
    col_clean <- tolower(gsub("[^a-zA-Z0-9]", "", col))
    if (startsWith(col_clean, target_lower) || startsWith(target_lower, col_clean)) {
      return(col)
    }
  }
  NULL
}

map_columns <- function(df, exposure_col, covariates, time_col, event_col, logs) {
  available <- names(df)
  col_map <- list()
  time_real <- time_col
  event_real <- event_col
  exposure_real <- exposure_col

  found <- find_col(time_col, available)
  if (!is.null(found)) {
    time_real <- found
    if (found != time_col) logs <- c(logs, list(log_entry("Col Map", paste("time:", time_col, "->", found))))
  } else {
    if ("los_hospital" %in% available) {
      time_real <- "los_hospital"
      logs <- c(logs, list(log_entry("Col Map", "time: fallback to los_hospital")))
    } else if ("los_icu" %in% available) {
      time_real <- "los_icu"
      logs <- c(logs, list(log_entry("Col Map", "time: fallback to los_icu")))
    }
  }

  found <- find_col(event_col, available)
  if (!is.null(found)) {
    event_real <- found
    if (found != event_col) logs <- c(logs, list(log_entry("Col Map", paste("event:", event_col, "->", found))))
  }

  found <- find_col(exposure_col, available)
  if (!is.null(found)) {
    exposure_real <- found
    if (found != exposure_col) logs <- c(logs, list(log_entry("Col Map", paste("exposure:", exposure_col, "->", found))))
  }

  mapped_covs <- c()
  for (cov in covariates) {
    found <- find_col(cov, available)
    if (!is.null(found)) {
      mapped_covs <- c(mapped_covs, cov)
      if (found != cov) {
        df[[cov]] <- df[[found]]
        logs <- c(logs, list(log_entry("Col Map", paste("covariate:", cov, "->", found))))
      }
    } else {
      logs <- c(logs, list(log_entry("Skip", paste("covariate", cov, "not found"))))
    }
  }

  list(
    df = df,
    time_col = time_real,
    event_col = event_real,
    exposure_col = exposure_real,
    covariates = mapped_covs,
    logs = logs
  )
}

p99_winsorize <- function(df, cols) {
  for (col in cols) {
    if (col %in% names(df)) {
      q99 <- quantile(df[[col]], 0.99, na.rm = TRUE)
      df[[col]] <- pmin(df[[col]], q99)
    }
  }
  df
}

ensure_numeric <- function(df, cols) {
  for (col in cols) {
    if (col %in% names(df)) {
      converted <- suppressWarnings(as.numeric(as.character(df[[col]])))
      # fix-targeted（第二轮打回 D3）：分类列（如 gender='M'/'F'）强转 numeric 会全体变 NA，
      # complete.cases 随之灭光全部行（RCS "Too few complete cases: 0"）。
      # 转换后全 NA 且原列存在有效值 → 保留原列（作为分类协变量参与模型），仅当原值无法转出任何数字时不动数字语义。
      if (all(is.na(converted)) && any(!is.na(df[[col]]) & df[[col]] != "")) {
        next
      }
      df[[col]] <- converted
    }
  }
  df
}

output_error <- function(msg, logs) {
  list(error = msg, log = logs)
}

find_col_with_suffix <- function(base_name, available, suffix = NULL) {
  if (base_name %in% available) return(base_name)
  if (!is.null(suffix)) {
    with_suffix <- paste0(base_name, suffix)
    if (with_suffix %in% available) return(with_suffix)
  }
  for (suf in c("_whole_stay_max", "_whole_stay_mean", "_whole_stay_min",
                "_first_72h_max", "_first_72h_mean",
                "_first_48h_max", "_first_48h_mean",
                "_first_24h_max", "_first_24h_mean", "_first_24h_min")) {
    candidate <- paste0(base_name, suf)
    if (candidate %in% available) return(candidate)
  }
  fuzzy <- find_col(base_name, available)
  if (!is.null(fuzzy)) return(fuzzy)
  NULL
}

COMPOUND_FORMULAS <- list(
  siri = list(
    display = "SIRI",
    components = c("neutrophil_count_10^9/L", "monocyte_count_10^9/L", "lymphocyte_count_10^9/L"),
    calc = function(v) v[[1]] * v[[2]] / pmax(v[[3]], 0.001)
  ),
  nlr = list(
    display = "NLR",
    components = c("neutrophil_count_10^9/L", "lymphocyte_count_10^9/L"),
    calc = function(v) v[[1]] / pmax(v[[2]], 0.001)
  ),
  plr = list(
    display = "PLR",
    components = c("platelet_count_10^9/L", "lymphocyte_count_10^9/L"),
    calc = function(v) v[[1]] / pmax(v[[2]], 0.001)
  ),
  mlr = list(
    display = "MLR",
    components = c("monocyte_count_10^9/L", "lymphocyte_count_10^9/L"),
    calc = function(v) v[[1]] / pmax(v[[2]], 0.001)
  ),
  sii = list(
    display = "SII",
    components = c("platelet_count_10^9/L", "neutrophil_count_10^9/L", "lymphocyte_count_10^9/L"),
    calc = function(v) v[[1]] * v[[2]] / pmax(v[[3]], 0.001)
  )
)

compute_compound_exposure <- function(df, exposure_col, logs, preferred_cols = NULL) {
  if (exposure_col %in% names(df)) {
    return(list(df = df, exposure_col = exposure_col, logs = logs))
  }

  key <- tolower(gsub("[^a-zA-Z0-9]", "", exposure_col))
  formula_info <- NULL
  for (name in names(COMPOUND_FORMULAS)) {
    if (name == key) {
      formula_info <- COMPOUND_FORMULAS[[name]]
      break
    }
  }

  if (is.null(formula_info)) {
    return(list(df = df, exposure_col = exposure_col, logs = c(logs, list(
      log_entry("Warning", paste("Exposure", exposure_col, "not found and no formula defined"))
    ))))
  }

  available <- names(df)
  comp_cols <- c()
  comp_found <- c()
  for (i in seq_along(formula_info$components)) {
    comp <- formula_info$components[i]
    found <- NULL
    if (!is.null(preferred_cols) && length(preferred_cols) >= i && nchar(preferred_cols[i]) > 0) {
      pref <- preferred_cols[i]
      if (pref %in% available) {
        found <- pref
      }
    }
    if (is.null(found)) {
      found <- find_col_with_suffix(comp, available)
    }
    if (is.null(found)) {
      logs <- c(logs, list(log_entry("Compound", paste("Component", comp, "not found for", formula_info$display))))
      return(list(df = df, exposure_col = exposure_col, logs = logs))
    }
    comp_cols <- c(comp_cols, found)
    comp_found <- c(comp_found, comp)
  }

  vals <- lapply(comp_cols, function(col) as.numeric(df[[col]]))
  df[[exposure_col]] <- formula_info$calc(vals)

  n_valid <- sum(!is.na(df[[exposure_col]]) & is.finite(df[[exposure_col]]))
  logs <- c(logs, list(log_entry("Compound", paste0(
    formula_info$display, " computed from: ", paste(comp_cols, collapse = ", "),
    " (", n_valid, " valid values)"
  ))))

  list(df = df, exposure_col = exposure_col, logs = logs)
}
